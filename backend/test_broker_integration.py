from io import BytesIO
import unittest
from unittest.mock import patch

from pydantic import SecretStr
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

import broker_api
import main
from broker_api import load_tinvest_portfolio
from database import Base
from models import BrokerCredential
from secret_storage import decrypt_secret, encrypt_secret
from broker_api import load_tinvest_operations


class BrokerIntegrationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(bind=self.engine)
        self.db = sessionmaker(bind=self.engine)()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        self.engine.dispose()

    def test_windows_protected_token_round_trips_and_status_never_returns_it(self):
        token = "test-read-only-token"
        encrypted = encrypt_secret(token)
        self.assertNotEqual(encrypted, token)
        self.assertEqual(decrypt_secret(encrypted), token)

        main.save_broker_token(main.BrokerTokenCreate(token=SecretStr(token)), self.db)
        stored = self.db.query(BrokerCredential).one()
        self.assertNotEqual(stored.encrypted_token, token)
        status = main.broker_status(self.db)
        self.assertEqual(status["configured"], True)
        self.assertNotIn("encrypted_token", status)
        self.assertNotIn(token, str(status))

    def test_read_only_portfolio_data_is_normalized_for_dashboard(self):
        def fake_request(service_method, token, payload):
            self.assertEqual(token, "read-only-token")
            if service_method == "UsersService/GetAccounts":
                return {"accounts": [
                    {"id": "open-id", "name": "Основной", "status": "ACCOUNT_STATUS_OPEN"},
                    {"id": "closed-id", "name": "Закрытый", "status": "ACCOUNT_STATUS_CLOSED"},
                ]}
            if service_method == "OperationsService/GetPortfolio":
                self.assertEqual(payload["currency"], "RUB")
                return {
                    "totalAmountPortfolio": {"units": "12500", "nano": 500000000, "currency": "rub"},
                    "expectedYield": {"units": "150", "nano": 250000000},
                    "positions": [{
                        "figi": "FIGI123",
                        "instrumentType": "share",
                        "quantity": {"units": "2", "nano": 500000000},
                        "currentPrice": {"units": "100", "nano": 125000000, "currency": "usd"},
                        "averagePositionPrice": {"units": "90", "nano": 0, "currency": "usd"},
                        "expectedYield": {"units": "150", "nano": 250000000},
                    }],
                }
            self.assertEqual(service_method, "OperationsService/GetOperationsByCursor")
            self.assertEqual(payload["accountId"], "open-id")
            self.assertEqual(payload["state"], "OPERATION_STATE_EXECUTED")
            self.assertEqual(payload["limit"], 7)
            self.assertTrue(payload["withoutTrades"])
            self.assertTrue(payload["from"].endswith("Z"))
            self.assertTrue(payload["to"].endswith("Z"))
            return {"items": [{
                "cursor": "operation-1",
                "id": "operation-1",
                "date": "2026-03-01T10:00:00Z",
                "description": "Покупка акций",
                "figi": "FIGI123",
                "payment": {"units": "-100", "nano": -250000000, "currency": "rub"},
            }]}

        with patch("broker_api._request", side_effect=fake_request) as request:
            portfolio = load_tinvest_portfolio("read-only-token")

        self.assertEqual(request.call_count, 3)
        self.assertEqual(portfolio["total_value_rub"], 12500.5)
        self.assertEqual(portfolio["total_yield_rub"], 150.25)
        self.assertEqual(portfolio["total_cost_rub"], 12350.25)
        self.assertEqual(len(portfolio["accounts"]), 1)
        self.assertEqual(portfolio["positions"][0]["instrument_id"], "FIGI123")
        self.assertAlmostEqual(portfolio["positions"][0]["market_value"], 250.3125)
        self.assertEqual(portfolio["positions"][0]["currency"], "USD")
        self.assertEqual(portfolio["recent_operations"], [{
            "id": "operation-1",
            "account_name": "Основной",
            "date": "2026-03-01T10:00:00Z",
            "description": "Покупка акций",
            "instrument_id": "FIGI123",
            "amount": -100.25,
            "currency": "RUB",
        }])

    def test_api_requests_use_current_documented_endpoint_paths(self):
        with patch("broker_api._OPENER") as opener:
            opener.open.side_effect = [
                BytesIO(b'{"accounts": []}'),
                BytesIO(b'{"positions": []}'),
                BytesIO(b'{"items": [], "hasNext": false}'),
                BytesIO(b'{"items": [], "hasNext": false}'),
            ]

            broker_api._request("UsersService/GetAccounts", "token", {})
            broker_api._request("OperationsService/GetPortfolio", "token", {})
            broker_api._request("OperationsService/GetOperationsByCursor", "token", {})
            broker_api._request("OperationsService/GetOperationsByCursor", "token", {})

        self.assertEqual(
            [call.args[0].full_url for call in opener.open.call_args_list],
            [
                "https://invest-public-api.tbank.ru/rest/"
                "tinkoff.public.invest.api.contract.v1.UsersService/GetAccounts",
                "https://invest-public-api.tbank.ru/rest/"
                "tinkoff.public.invest.api.contract.v1.OperationsService/GetPortfolio",
                "https://invest-public-api.tbank.ru/rest/"
                "tinkoff.public.invest.api.contract.v1.OperationsService/GetOperationsByCursor",
                "https://invest-public-api.tbank.ru/rest/"
                "tinkoff.public.invest.api.contract.v1.OperationsService/GetOperationsByCursor",
            ],
        )

    def test_all_operations_follow_cursor_pages_and_sort_newest_first(self):
        def fake_request(service_method, token, payload):
            if service_method == "UsersService/GetAccounts":
                return {"accounts": [
                    {"id": "open-id", "name": "Основной", "status": "ACCOUNT_STATUS_OPEN"},
                    {"id": "closed-id", "name": "Закрытый", "status": "ACCOUNT_STATUS_CLOSED"},
                ]}
            self.assertEqual(service_method, "OperationsService/GetOperationsByCursor")
            self.assertEqual(token, "read-only-token")
            self.assertEqual(payload["accountId"], "open-id")
            self.assertEqual(payload["limit"], 1000)
            self.assertTrue(payload["withoutTrades"])
            if "cursor" not in payload:
                return {
                    "hasNext": True,
                    "nextCursor": "next-page",
                    "items": [{
                        "cursor": "first-item",
                        "date": "2026-03-01T10:00:00Z",
                        "description": "Покупка",
                        "payment": {"units": "-100", "nano": 0, "currency": "rub"},
                    }],
                }
            self.assertEqual(payload["cursor"], "next-page")
            return {
                "hasNext": False,
                "items": [{
                    "id": "second",
                    "date": "2026-03-02T10:00:00Z",
                    "name": "Продажа",
                    "figi": "FIGI123",
                    "payment": {"units": "150", "nano": 0, "currency": "rub"},
                }],
            }

        with patch("broker_api._request", side_effect=fake_request) as request:
            operations = load_tinvest_operations("read-only-token")

        self.assertEqual(request.call_count, 3)
        self.assertNotIn("cursor", request.call_args_list[1].args[2])
        self.assertEqual(request.call_args_list[2].args[2]["cursor"], "next-page")
        self.assertEqual([operation["id"] for operation in operations], ["second", "first-item"])
        self.assertEqual(operations[0]["description"], "Продажа")
        self.assertEqual(operations[0]["account_name"], "Основной")
        self.assertEqual(operations[1]["amount"], -100)


if __name__ == "__main__":
    unittest.main()
