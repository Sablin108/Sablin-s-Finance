import json
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from fastapi import HTTPException


_API_BASE_URL = "https://invest-public-api.tbank.ru/rest/tinkoff.public.invest.api.contract.v1"


class _NoRedirectHandler(HTTPRedirectHandler):
    def redirect_request(self, request, response, code, message, headers, new_url):
        return None


_OPENER = build_opener(ProxyHandler({}), _NoRedirectHandler())


def _request(service_method: str, token: str, payload: dict[str, Any]) -> dict[str, Any]:
    request = Request(
        f"{_API_BASE_URL}.{service_method}",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        },
        method="POST",
    )
    try:
        with _OPENER.open(request, timeout=20) as response:
            data = json.loads(response.read())
    except HTTPError as error:
        if error.code in (401, 403):
            raise HTTPException(status_code=502, detail="T-Invest отклонил токен или не хватает прав на чтение") from None
        raise HTTPException(status_code=502, detail=f"Ошибка ответа T-Invest API ({error.code})") from None
    except URLError:
        raise HTTPException(status_code=502, detail="Не удалось подключиться к T-Invest API") from None
    except json.JSONDecodeError:
        raise HTTPException(status_code=502, detail="T-Invest API вернул некорректный ответ") from None

    if not isinstance(data, dict):
        raise HTTPException(status_code=502, detail="T-Invest API вернул ответ неожиданного формата")
    return data


def _number(value: Any) -> float:
    if isinstance(value, dict):
        units = float(value.get("units", 0))
        nano = float(value.get("nano", 0))
        return units + nano / 1_000_000_000
    if isinstance(value, (int, float)):
        return float(value)
    return 0.0


def _money_currency(value: Any) -> str:
    return str(value.get("currency", "RUB")).upper() if isinstance(value, dict) else "RUB"


def load_tinvest_portfolio(token: str) -> dict[str, Any]:
    account_response = _request("UsersService/GetAccounts", token, {})
    broker_accounts = account_response.get("accounts", [])
    if not isinstance(broker_accounts, list):
        raise HTTPException(status_code=502, detail="T-Invest API вернул некорректный список счетов")

    accounts: list[dict[str, Any]] = []
    positions: list[dict[str, Any]] = []
    recent_operations: list[dict[str, Any]] = []
    total_value_rub = 0.0
    total_yield_rub = 0.0
    operations_to = datetime.now(timezone.utc)
    operations_from = operations_to - timedelta(days=30)
    operations_range = {
        "from": operations_from.isoformat().replace("+00:00", "Z"),
        "to": operations_to.isoformat().replace("+00:00", "Z"),
    }

    for account in broker_accounts:
        if not isinstance(account, dict) or not account.get("id"):
            continue
        if account.get("status") not in (None, "ACCOUNT_STATUS_OPEN"):
            continue
        portfolio = _request(
            "OperationsService/GetPortfolio",
            token,
            {"accountId": account["id"], "currency": "RUB"},
        )
        account_value = _number(portfolio.get("totalAmountPortfolio"))
        account_yield = _number(portfolio.get("expectedYield"))
        account_name = str(account.get("name") or account["id"])
        accounts.append({
            "id": str(account["id"]),
            "name": account_name,
            "value_rub": account_value,
            "yield_rub": account_yield,
        })
        total_value_rub += account_value
        total_yield_rub += account_yield

        portfolio_positions = portfolio.get("positions", [])
        if not isinstance(portfolio_positions, list):
            raise HTTPException(status_code=502, detail="T-Invest API вернул некорректные данные портфеля")
        for position in portfolio_positions:
            if not isinstance(position, dict):
                continue
            quantity = _number(position.get("quantity"))
            current_price = _number(position.get("currentPrice"))
            average_price = _number(position.get("averagePositionPrice"))
            if quantity == 0:
                continue
            positions.append({
                "account_id": str(account["id"]),
                "account_name": account_name,
                "instrument_id": str(position.get("figi") or position.get("instrumentUid") or "—"),
                "instrument_type": str(position.get("instrumentType") or "Инструмент"),
                "quantity": quantity,
                "current_price": current_price,
                "average_price": average_price,
                "market_value": quantity * current_price,
                "currency": _money_currency(position.get("currentPrice")),
                "yield_rub": _number(position.get("expectedYield")),
            })

        operations_response = _request(
            "OperationsService/GetOperationsByCursor",
            token,
            {
                "accountId": str(account["id"]),
                **operations_range,
                "limit": 7,
                "state": "OPERATION_STATE_EXECUTED",
                "withoutTrades": True,
            },
        )
        operations = operations_response.get("items", [])
        if not isinstance(operations, list):
            raise HTTPException(status_code=502, detail="T-Invest API вернул некорректный список операций")
        for operation in operations:
            if not isinstance(operation, dict) or not operation.get("date"):
                continue
            recent_operations.append({
                "id": str(operation.get("id") or operation.get("cursor") or f'{account["id"]}-{operation["date"]}-{len(recent_operations)}'),
                "account_name": account_name,
                "date": str(operation["date"]),
                "description": str(operation.get("description") or operation.get("name") or operation.get("type") or "Операция"),
                "instrument_id": str(operation.get("figi") or operation.get("instrumentUid") or ""),
                "amount": _number(operation.get("payment")),
                "currency": _money_currency(operation.get("payment")),
            })

    positions.sort(key=lambda position: position["market_value"], reverse=True)
    recent_operations.sort(key=lambda operation: operation["date"], reverse=True)
    return {
        "accounts": accounts,
        "positions": positions,
        "recent_operations": recent_operations[:7],
        "total_value_rub": total_value_rub,
        "total_yield_rub": total_yield_rub,
        "total_cost_rub": total_value_rub - total_yield_rub,
    }


def load_tinvest_operations(token: str) -> list[dict[str, Any]]:
    account_response = _request("UsersService/GetAccounts", token, {})
    broker_accounts = account_response.get("accounts", [])
    if not isinstance(broker_accounts, list):
        raise HTTPException(status_code=502, detail="T-Invest API вернул некорректный список счетов")

    operations: list[dict[str, Any]] = []
    for account in broker_accounts:
        if not isinstance(account, dict) or not account.get("id"):
            continue
        if account.get("status") not in (None, "ACCOUNT_STATUS_OPEN"):
            continue

        cursor = ""
        seen_cursors: set[str] = set()
        while True:
            payload: dict[str, Any] = {
                "accountId": str(account["id"]),
                "limit": 1000,
                "state": "OPERATION_STATE_EXECUTED",
                "withoutTrades": True,
            }
            if cursor:
                payload["cursor"] = cursor
            response = _request("OperationsService/GetOperationsByCursor", token, payload)
            items = response.get("items", [])
            if not isinstance(items, list):
                raise HTTPException(status_code=502, detail="T-Invest API вернул некорректный список операций")

            for operation in items:
                if not isinstance(operation, dict) or not operation.get("date"):
                    continue
                operations.append({
                    "id": str(operation.get("id") or operation.get("cursor") or f'{account["id"]}-{operation["date"]}-{len(operations)}'),
                    "account_id": str(account["id"]),
                    "account_name": str(account.get("name") or account["id"]),
                    "date": str(operation["date"]),
                    "description": str(operation.get("description") or operation.get("name") or operation.get("type") or "Операция"),
                    "instrument_id": str(operation.get("figi") or operation.get("instrumentUid") or ""),
                    "amount": _number(operation.get("payment")),
                    "currency": _money_currency(operation.get("payment")),
                })

            if not response.get("hasNext"):
                break
            next_cursor = response.get("nextCursor")
            if not isinstance(next_cursor, str) or not next_cursor or next_cursor in seen_cursors:
                raise HTTPException(status_code=502, detail="T-Invest API вернул некорректный курсор списка операций")
            seen_cursors.add(next_cursor)
            cursor = next_cursor

    operations.sort(key=lambda operation: operation["date"], reverse=True)
    return operations
