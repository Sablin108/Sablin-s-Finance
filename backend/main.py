import asyncio
import logging
import math
import re
import sqlite3
from datetime import datetime
from io import BytesIO
from typing import Any, Literal
from urllib.error import URLError
from urllib.request import Request, urlopen
from uuid import uuid4
import xml.etree.ElementTree as ElementTree
from sqlalchemy import func, text

from fastapi import Depends, FastAPI, File, Form, HTTPException, UploadFile
from fastapi.encoders import jsonable_encoder
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError
from pypdf import PdfReader
from sqlalchemy.orm import Session

from automatic_backup import create_database_backup
from database import Base, DATABASE_PATH, engine, get_db
from models import Account, AppSetting, BankStatementImport, BrokerCredential, Category, PortfolioAsset, Transaction
from broker_api import load_tinvest_operations, load_tinvest_portfolio
from secret_storage import SecretStorageError, decrypt_secret, encrypt_secret


app = FastAPI(title="Sablin Finance API", version="1.0.0")
logger = logging.getLogger(__name__)


async def daily_backup_loop():
    while True:
        await asyncio.sleep(60 * 60)
        try:
            backup_path = create_database_backup("daily", DATABASE_PATH)
            logger.info("Daily SQLite backup is available at %s", backup_path)
        except (OSError, sqlite3.Error):
            logger.exception("Could not create or verify the daily SQLite backup")


@app.on_event("shutdown")
async def stop_daily_backup_loop():
    backup_task = getattr(app.state, "daily_backup_task", None)
    if backup_task is not None:
        backup_task.cancel()
        try:
            await backup_task
        except asyncio.CancelledError:
            pass
app.add_middleware(
    CORSMiddleware,
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1):51(7[3-9]|[89]\d)",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

APP_SETTING_DEFAULTS: dict[str, Any] = {
    "goals": [],
    "budget_plans": {},
    "monthly_budget": None,
    "confirmed_no_spend_days": [],
}


class TransactionCreate(BaseModel):
    title: str
    category: str = ""
    amount: float
    kind: str
    date: datetime | None = None
    account_id: int | None = None
    comment: str = ""
    tags: str = ""
    checked: bool = False


class TransactionUpdate(BaseModel):
    title: str | None = None
    category: str | None = None
    amount: float | None = None
    kind: str | None = None
    date: datetime | None = None
    account_id: int | None = None
    comment: str | None = None
    tags: str | None = None
    checked: bool | None = None
    apply_category_to_imports: bool = False


class TransactionBulkUpdate(BaseModel):
    ids: list[int]
    category: str | None = None
    account_id: int | None = None
    checked: bool | None = None


class CategoryCreate(BaseModel):
    name: str
    parent_id: int | None = None
    color: str = "#7c3aed"
    kind: Literal["income", "expense", "investment", "both"] = "expense"


class CategoryUpdate(BaseModel):
    name: str | None = None
    kind: Literal["income", "expense", "investment", "both"] | None = None


class AssetCreate(BaseModel):
    symbol: str
    name: str
    quantity: float
    avg_price: float
    current_price: float
    color: str = "#7c3aed"


class AccountCreate(BaseModel):
    name: str
    bank: str
    account_type: str
    balance: float = 0
    currency: str = "RUB"
    color: str = "#8b5cf6"
    icon: str = "wallet"
    include_in_total: bool = True
    is_liquid: bool = False
    is_primary: bool = False
    archived: bool = False
    notes: str = ""
    interest_rate: float | None = Field(default=None, ge=0, le=1000)
    interest_basis: Literal["daily", "minimum"] = "daily"
    credit_amount: float | None = Field(default=None, ge=0)


class AccountUpdate(BaseModel):
    name: str | None = None
    bank: str | None = None
    account_type: str | None = None
    balance: float | None = None
    currency: str | None = None
    color: str | None = None
    icon: str | None = None
    include_in_total: bool | None = None
    is_liquid: bool | None = None
    is_primary: bool | None = None
    archived: bool | None = None
    notes: str | None = None
    interest_rate: float | None = Field(default=None, ge=0, le=1000)
    interest_basis: Literal["daily", "minimum"] | None = None
    credit_amount: float | None = Field(default=None, ge=0)
    create_adjustment: bool = False


class AccountOrderUpdate(BaseModel):
    account_ids: list[int]


class BrokerTokenCreate(BaseModel):
    token: SecretStr


class TransferCreate(BaseModel):
    from_account_id: int
    to_account_id: int
    amount: float
    rate: float = 1
    date: datetime | None = None
    debt_type: Literal["none", "debt", "repayment"] = "none"
    debt_account_id: int | None = None


class ReconcileCreate(BaseModel):
    account_id: int
    real_balance: float


class BankOperationCreate(BaseModel):
    title: str
    category: str
    amount: float
    date: datetime


class AppDataMigration(BaseModel):
    goals: list[dict[str, Any]] | None = None
    budget_plans: dict[str, Any] | None = None
    monthly_budget: float | None = Field(default=None, ge=0)
    confirmed_no_spend_days: list[str] | None = None


class AppDataValue(BaseModel):
    value: Any


class BackupRow(BaseModel):
    model_config = ConfigDict(extra="forbid")


class BackupAccount(BackupRow):
    id: int = Field(gt=0)
    name: str
    bank: str
    account_type: str
    balance: float
    currency: str
    color: str
    icon: str
    include_in_total: bool
    is_liquid: bool
    is_primary: bool
    archived: bool
    notes: str
    sort_order: int
    interest_rate: float | None = None
    interest_basis: Literal["daily", "minimum"] = "daily"
    credit_amount: float | None = None


class BackupCategory(BackupRow):
    id: int = Field(gt=0)
    name: str
    parent_id: int | None
    color: str
    kind: Literal["income", "expense", "investment", "both"] = "both"


class BackupStatementImport(BackupRow):
    id: int = Field(gt=0)
    account_id: int = Field(gt=0)
    file_name: str
    imported_at: datetime
    parsed: int = Field(ge=0)
    created: int = Field(ge=0)
    skipped: int = Field(ge=0)
    previous_balance: float | None
    resulting_balance: float | None
    period_start: datetime | None = None
    period_end: datetime | None = None


class BackupAsset(BackupRow):
    id: int = Field(gt=0)
    symbol: str
    name: str
    quantity: float
    avg_price: float
    current_price: float
    color: str


class BackupTransaction(BackupRow):
    id: int = Field(gt=0)
    title: str
    category: str
    amount: float
    kind: Literal["income", "expense", "transfer"]
    date: datetime
    account_id: int | None
    bank_import_id: int | None
    transfer_group_id: str | None
    comment: str
    tags: str
    checked: bool


class BackupData(BackupRow):
    accounts: list[BackupAccount]
    categories: list[BackupCategory]
    bank_statement_imports: list[BackupStatementImport]
    portfolio_assets: list[BackupAsset]
    transactions: list[BackupTransaction]
    app_settings: dict[str, Any] | None = None


class FinanceBackup(BackupRow):
    format: Literal["sablins-finance-backup"]
    version: Literal[1]
    exported_at: datetime
    data: BackupData


def validate_backup_data(backup: FinanceBackup) -> None:
    data = backup.data
    accounts = {row.id for row in data.accounts}
    categories = {row.id for row in data.categories}
    statement_imports = {row.id for row in data.bank_statement_imports}

    for rows in (
        data.accounts,
        data.categories,
        data.bank_statement_imports,
        data.portfolio_assets,
        data.transactions,
    ):
        ids = [row.id for row in rows]
        if len(ids) != len(set(ids)):
            raise HTTPException(status_code=400, detail="В резервной копии обнаружены повторяющиеся идентификаторы")

    if sum(account.is_primary for account in data.accounts) > 1:
        raise HTTPException(status_code=400, detail="В резервной копии указано несколько основных счетов")
    for category in data.categories:
        if category.parent_id is not None and category.parent_id not in categories:
            raise HTTPException(status_code=400, detail="В резервной копии есть категория с отсутствующим родителем")
    for statement in data.bank_statement_imports:
        if statement.account_id not in accounts:
            raise HTTPException(status_code=400, detail="В резервной копии есть импорт выписки для отсутствующего счёта")
    for transaction in data.transactions:
        if transaction.account_id is not None and transaction.account_id not in accounts:
            raise HTTPException(status_code=400, detail="В резервной копии есть операция для отсутствующего счёта")
        if transaction.bank_import_id is not None and transaction.bank_import_id not in statement_imports:
            raise HTTPException(status_code=400, detail="В резервной копии есть операция с отсутствующим импортом выписки")

    numeric_values = [
        *(account.balance for account in data.accounts),
        *(asset.quantity for asset in data.portfolio_assets),
        *(asset.avg_price for asset in data.portfolio_assets),
        *(asset.current_price for asset in data.portfolio_assets),
        *(transaction.amount for transaction in data.transactions),
        *(value for item in data.bank_statement_imports for value in (item.previous_balance, item.resulting_balance) if value is not None),
    ]
    if any(not math.isfinite(value) for value in numeric_values):
        raise HTTPException(status_code=400, detail="В резервной копии найдены некорректные числовые значения")
    if data.app_settings is not None:
        if set(data.app_settings) - set(APP_SETTING_DEFAULTS):
            raise HTTPException(status_code=400, detail="В резервной копии есть неизвестные настройки приложения")
        for key, value in data.app_settings.items():
            try:
                validate_app_setting(key, value)
            except ValueError as error:
                raise HTTPException(status_code=400, detail="В резервной копии есть некорректные настройки приложения") from error


def validate_app_setting(key: str, value: Any) -> None:
    if key not in APP_SETTING_DEFAULTS:
        raise ValueError("Unknown application setting")
    if key == "goals":
        if not isinstance(value, list) or any(not isinstance(goal, dict) for goal in value):
            raise ValueError("Goals must be an array of objects")
    elif key == "budget_plans":
        if not isinstance(value, dict) or any(
            not isinstance(year_plans, dict)
            or any(
                not isinstance(plan, dict)
                or isinstance(plan.get("monthly"), bool)
                or not isinstance(plan.get("monthly"), (int, float))
                or not math.isfinite(plan["monthly"])
                or plan["monthly"] < 0
                or isinstance(plan.get("reserveYear"), bool)
                or not isinstance(plan.get("reserveYear"), (int, float))
                or not math.isfinite(plan["reserveYear"])
                or plan["reserveYear"] < 0
                or not isinstance(plan.get("mandatory"), bool)
                or "includeInIncomeTotal" in plan and not isinstance(plan["includeInIncomeTotal"], bool)
                for plan in year_plans.values()
            )
            for year_plans in value.values()
        ):
            raise ValueError("Budget plans have an invalid shape")
    elif key == "monthly_budget":
        if value is not None and (
            isinstance(value, bool)
            or not isinstance(value, (int, float))
            or not math.isfinite(value)
            or value < 0
        ):
            raise ValueError("Monthly budget must be a nonnegative finite number or null")
    elif key == "confirmed_no_spend_days":
        if not isinstance(value, list):
            raise ValueError("Confirmed no-spend days have an invalid shape")
        for day in value:
            if not isinstance(day, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", day):
                raise ValueError("Confirmed no-spend days have an invalid shape")
            try:
                valid_day = datetime.strptime(day, "%Y-%m-%d").strftime("%Y-%m-%d") == day
            except ValueError as error:
                raise ValueError("Confirmed no-spend days have an invalid shape") from error
            if not valid_day:
                raise ValueError("Confirmed no-spend days have an invalid shape")


def app_settings_response(db: Session) -> dict[str, Any]:
    stored = {setting.key: setting.value for setting in db.query(AppSetting).all()}
    return {
        "settings": {
            key: stored[key] if key in stored else default
            for key, default in APP_SETTING_DEFAULTS.items()
        },
        "initialized": {key: key in stored for key in APP_SETTING_DEFAULTS},
    }


@app.get("/api/app-data")
def get_app_data(db: Session = Depends(get_db)):
    return app_settings_response(db)


@app.post("/api/app-data/import-legacy")
def import_legacy_app_data(payload: AppDataMigration, db: Session = Depends(get_db)):
    imported: list[str] = []
    unchanged: list[str] = []
    conflicts: list[str] = []
    try:
        for key in APP_SETTING_DEFAULTS:
            if key not in payload.model_fields_set:
                continue
            value = getattr(payload, key)
            if key != "monthly_budget" and value is None:
                raise HTTPException(status_code=422, detail=f"Некорректные данные настройки {key}")
            try:
                validate_app_setting(key, value)
            except ValueError as error:
                raise HTTPException(status_code=422, detail=f"Некорректные данные настройки {key}") from error

            existing = db.get(AppSetting, key)
            if existing is None:
                db.add(AppSetting(key=key, value=value))
                imported.append(key)
            elif existing.value == value:
                unchanged.append(key)
            else:
                conflicts.append(key)
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        **app_settings_response(db),
        "imported": imported,
        "unchanged": unchanged,
        "conflicts": conflicts,
    }


@app.put("/api/app-data/{key}")
def update_app_data(key: str, payload: AppDataValue, db: Session = Depends(get_db)):
    if key not in APP_SETTING_DEFAULTS:
        raise HTTPException(status_code=404, detail="Неизвестная настройка приложения")
    try:
        validate_app_setting(key, payload.value)
    except ValueError as error:
        raise HTTPException(status_code=422, detail="Некорректные данные настройки приложения") from error

    setting = db.get(AppSetting, key)
    if setting is not None and key == "goals" and setting.value != payload.value:
        try:
            create_database_backup("before-change", DATABASE_PATH)
        except (OSError, sqlite3.Error) as error:
            raise HTTPException(
                status_code=503,
                detail="Не удалось создать резервную копию перед изменением целей; данные не изменены",
            ) from error
    if setting is None:
        db.add(AppSetting(key=key, value=payload.value))
    else:
        setting.value = payload.value
    db.commit()
    return app_settings_response(db)


def parse_russian_amount(value: str) -> float:
    normalized = value.replace("₽", "").replace("\xa0", "").replace(" ", "")
    normalized = normalized.replace(",", ".")
    return float(normalized)


def classify_category(description: str) -> str:
    text = description.lower()
    if any(word in text for word in ("пятеро", "пятёрочка", "magnit", "magnit", "auchan", "spar", "перекресток", "покупк", "магазин", "aul", "domlenta")):
        return "Продукты"
    if any(word in text for word in ("кафе", "coffee", "кофе", "ресторан", "burger", "pizza", "пицц", "kafe", "kruassan", "chit", "sushi")):
        return "Рестораны"
    if any(word in text for word in ("яндекс", "yandex", "taxi", "такси", "metro", "транспорт", "siticard", "авто")):
        return "Транспорт"
    if any(word in text for word in ("жкх", "zhku", "com", "сберч", "мтс", "ростелеком", "mobile", "телеком")):
        return "Коммунальные услуги"
    if any(word in text for word in ("аптека", "apteka", "витаптека", "gemotest", "medicine")):
        return "Здоровье"
    if any(word in text for word in ("перевод", "пополнение", "внесение", "вывод средств", "внутриб")):
        return "Переводы"
    if any(word in text for word in ("брокер", "инвест")):
        return "Инвестиции"
    if any(word in text for word in ("кэшбэк", "cashback", "возврат", "отмена")):
        return "Возвраты"
    return "Прочее"


def parse_tbank_pdf(pdf_bytes: bytes) -> tuple[list[dict], str | None, str | None, float | None]:
    reader = PdfReader(BytesIO(pdf_bytes))
    operations: list[dict] = []
    account_number: str | None = None
    balance: float | None = None
    block_pattern = re.compile(
        r"(?m)^(\d{2}\.\d{2}\.\d{4})\s*\n(\d{2}:\d{2})\s*\n"
        r"(\d{2}\.\d{2}\.\d{4})\s*\n(\d{2}:\d{2})\s*\n"
    )

    for page_number, page in enumerate(reader.pages):
        text = page.extract_text() or ""
        if account_number is None:
            account_match = re.search(r"Номер лицевого счета:\s*(\d+)", text)
            if account_match:
                account_number = account_match.group(1)
        if balance is None:
            balance_match = re.search(
                r"Сумма доступного остатка на\s+\d{2}\.\d{2}\.\d{4}:\s*([+\-]?\s*[\d \xa0]+[.,]\d{2})",
                text,
            )
            if balance_match:
                try:
                    balance = parse_russian_amount(balance_match.group(1))
                except ValueError:
                    balance = None

        matches = list(block_pattern.finditer(text))
        for index, match in enumerate(matches):
            end = matches[index + 1].start() if index + 1 < len(matches) else len(text)
            block = text[match.end():end]
            lines = [line.strip() for line in block.splitlines() if line.strip()]
            amount_line_index = next(
                (i for i, line in enumerate(lines) if "₽" in line),
                None,
            )
            if amount_line_index is None:
                continue

            amount_line = lines[amount_line_index]
            amounts = re.findall(r"[+\-]?\s*\d[\d \xa0]*[.,]\d{2}", amount_line)
            if not amounts:
                continue
            try:
                amount = parse_russian_amount(amounts[0])
            except ValueError:
                continue

            description_parts: list[str] = []
            description_after_amount = re.sub(
                r"^[+\-]?\s*\d[\d \xa0]*[.,]\d{2}\s*₽\s*",
                "",
                amount_line,
            )
            description_after_amount = re.sub(
                r"^[+\-]?\s*\d[\d \xa0]*[.,]\d{2}\s*₽\s*",
                "",
                description_after_amount,
            ).strip()
            if description_after_amount:
                description_parts.append(description_after_amount)

            for line in lines[amount_line_index + 1:]:
                if re.fullmatch(r"\d{4}", line):
                    break
                if re.search(r"\b(?:RUS|Россия|RUSSIA)\b", line, re.IGNORECASE):
                    continue
                if re.fullmatch(r"\d{4,}", line):
                    continue
                description_parts.append(line)

            description = " ".join(description_parts)
            description = re.sub(r"\s+", " ", description).strip(" -")
            if not description:
                description = "Банковская операция"

            try:
                operation_date = datetime.strptime(match.group(1), "%d.%m.%Y")
                operation_date = operation_date.replace(hour=int(match.group(2)[:2]), minute=int(match.group(2)[3:]))
            except ValueError:
                continue

            operations.append({
                "title": description,
                "category": "",
                "amount": amount,
                "date": operation_date,
            })

    if not account_number:
        account_number = None
    return operations, account_number, None, balance


@app.on_event("startup")
def startup():
    database_existed = DATABASE_PATH.is_file()
    if database_existed:
        try:
            backup_path = create_database_backup("daily", DATABASE_PATH)
            logger.info("Daily SQLite backup is available at %s", backup_path)
        except (OSError, sqlite3.Error):
            logger.exception("Could not create or verify the daily SQLite backup")
            raise

    Base.metadata.create_all(bind=engine)
    with engine.begin() as connection:
        account_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(accounts)"))}
        migrations = {
            "icon": "ALTER TABLE accounts ADD COLUMN icon VARCHAR NOT NULL DEFAULT 'wallet'",
            "include_in_total": "ALTER TABLE accounts ADD COLUMN include_in_total BOOLEAN NOT NULL DEFAULT 1",
            "is_liquid": "ALTER TABLE accounts ADD COLUMN is_liquid BOOLEAN NOT NULL DEFAULT 0",
            "is_primary": "ALTER TABLE accounts ADD COLUMN is_primary BOOLEAN NOT NULL DEFAULT 0",
            "archived": "ALTER TABLE accounts ADD COLUMN archived BOOLEAN NOT NULL DEFAULT 0",
            "notes": "ALTER TABLE accounts ADD COLUMN notes VARCHAR NOT NULL DEFAULT ''",
            "interest_rate": "ALTER TABLE accounts ADD COLUMN interest_rate FLOAT",
            "interest_basis": "ALTER TABLE accounts ADD COLUMN interest_basis VARCHAR NOT NULL DEFAULT 'daily'",
            "credit_amount": "ALTER TABLE accounts ADD COLUMN credit_amount FLOAT",
        }
        for column, statement in migrations.items():
            if column not in account_columns:
                connection.execute(text(statement))
        category_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(categories)"))}
        if "kind" not in category_columns:
            connection.execute(text("ALTER TABLE categories ADD COLUMN kind VARCHAR NOT NULL DEFAULT 'both'"))
            category_rows = connection.execute(text("SELECT id, name, parent_id FROM categories")).fetchall()
            kinds_by_id: dict[int, str] = {}
            children_by_parent: dict[int, list[int]] = {}
            for category_id, name, parent_id in category_rows:
                used_kinds = {
                    row[0]
                    for row in connection.execute(
                        text("SELECT DISTINCT kind FROM transactions WHERE category = :name AND kind IN ('income', 'expense')"),
                        {"name": name},
                    ).fetchall()
                }
                kind = next(iter(used_kinds)) if len(used_kinds) == 1 else "both"
                kinds_by_id[category_id] = kind
                if parent_id is not None:
                    children_by_parent.setdefault(parent_id, []).append(category_id)
                if used_kinds:
                    connection.execute(
                        text("UPDATE categories SET kind = :kind WHERE id = :id"),
                        {"kind": kind, "id": category_id},
                    )
            for parent_id, child_ids in children_by_parent.items():
                if parent_id not in kinds_by_id:
                    continue
                child_kinds = {kinds_by_id[child_id] for child_id in child_ids}
                if len(child_kinds) == 1 and child_kinds != {"both"} and kinds_by_id[parent_id] == "both":
                    connection.execute(
                        text("UPDATE categories SET kind = :kind WHERE id = :id"),
                        {"kind": child_kinds.pop(), "id": parent_id},
                    )
        import_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(bank_statement_imports)"))}
        import_migrations = {
            "period_start": "ALTER TABLE bank_statement_imports ADD COLUMN period_start DATETIME",
            "period_end": "ALTER TABLE bank_statement_imports ADD COLUMN period_end DATETIME",
        }
        for column, statement in import_migrations.items():
            if column not in import_columns:
                connection.execute(text(statement))
        if "sort_order" not in account_columns:
            connection.execute(text("ALTER TABLE accounts ADD COLUMN sort_order INTEGER NOT NULL DEFAULT 0"))
            connection.execute(text("UPDATE accounts SET sort_order = id"))
        transaction_columns = {row[1] for row in connection.execute(text("PRAGMA table_info(transactions)"))}
        if "account_id" not in transaction_columns:
            connection.execute(text("ALTER TABLE transactions ADD COLUMN account_id INTEGER"))
        if "bank_import_id" not in transaction_columns:
            connection.execute(text("ALTER TABLE transactions ADD COLUMN bank_import_id INTEGER"))
        transaction_migrations = {
            "transfer_group_id": "ALTER TABLE transactions ADD COLUMN transfer_group_id VARCHAR",
            "comment": "ALTER TABLE transactions ADD COLUMN comment VARCHAR NOT NULL DEFAULT ''",
            "tags": "ALTER TABLE transactions ADD COLUMN tags VARCHAR NOT NULL DEFAULT ''",
            "checked": "ALTER TABLE transactions ADD COLUMN checked BOOLEAN NOT NOT NULL DEFAULT 0",
        }
        transaction_migrations["checked"] = "ALTER TABLE transactions ADD COLUMN checked BOOLEAN NOT NULL DEFAULT 0"
        for column, statement in transaction_migrations.items():
            if column not in transaction_columns:
                connection.execute(text(statement))
        connection.execute(text(
            "UPDATE bank_statement_imports "
            "SET period_start = (SELECT MIN(date) FROM transactions WHERE bank_import_id = bank_statement_imports.id), "
            "period_end = (SELECT MAX(date) FROM transactions WHERE bank_import_id = bank_statement_imports.id) "
            "WHERE period_start IS NULL OR period_end IS NULL"
        ))
        connection.execute(text(
            "CREATE INDEX IF NOT EXISTS ix_transactions_transfer_group_id "
            "ON transactions (transfer_group_id)"
        ))
        connection.execute(text(
            "UPDATE transactions SET kind = 'transfer' "
            "WHERE category = 'Переводы' AND kind IN ('income', 'expense') "
            "AND (title LIKE 'Перевод на «%' OR title LIKE 'Перевод со счёта «%')"
        ))
    if not database_existed:
        try:
            backup_path = create_database_backup("daily", DATABASE_PATH)
            logger.info("Initial SQLite backup is available at %s", backup_path)
        except (OSError, sqlite3.Error):
            logger.exception("Could not create or verify the initial SQLite backup")
            raise
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    app.state.daily_backup_task = loop.create_task(daily_backup_loop())


@app.get("/api/backup/export")
def export_backup(db: Session = Depends(get_db)):
    def rows(model):
        return [
            {column.name: getattr(record, column.name) for column in model.__table__.columns}
            for record in db.query(model).order_by(model.id).all()
        ]

    export_date = datetime.now().astimezone()
    backup_filename = f"Sablin_Finance_Backup ({export_date.strftime('%d.%m.%Y')}).json"
    backup = {
        "format": "sablins-finance-backup",
        "version": 1,
        "exported_at": export_date,
        "data": {
            "accounts": rows(Account),
            "categories": rows(Category),
            "bank_statement_imports": rows(BankStatementImport),
            "portfolio_assets": rows(PortfolioAsset),
            "transactions": rows(Transaction),
            "app_settings": {
                setting.key: setting.value
                for setting in db.query(AppSetting).order_by(AppSetting.key).all()
            },
        },
    }
    return JSONResponse(
        content=jsonable_encoder(backup),
        headers={"Content-Disposition": f'attachment; filename="{backup_filename}"'},
    )


@app.post("/api/backup/import")
async def import_backup(
    file: UploadFile = File(...),
    confirm_replace: bool = Form(False),
    db: Session = Depends(get_db),
):
    if not confirm_replace:
        await file.close()
        raise HTTPException(status_code=400, detail="Подтвердите замену текущих данных перед импортом")

    max_backup_size = 50 * 1024 * 1024
    try:
        contents = await file.read(max_backup_size + 1)
    finally:
        await file.close()
    if len(contents) > max_backup_size:
        raise HTTPException(status_code=413, detail="Файл резервной копии превышает 50 МБ")

    try:
        backup = FinanceBackup.model_validate_json(contents)
    except ValidationError:
        raise HTTPException(status_code=400, detail="Файл не является корректной резервной копией Sablin's Finance версии 1")
    validate_backup_data(backup)

    try:
        backup_path = create_database_backup("before-import", DATABASE_PATH)
        logger.info("Pre-import SQLite backup is available at %s", backup_path)
    except (OSError, sqlite3.Error) as error:
        raise HTTPException(
            status_code=503,
            detail="Не удалось создать резервную копию; импорт отменён, текущие данные не изменены",
        ) from error

    try:
        for model in (Transaction, BankStatementImport, PortfolioAsset, Category, Account):
            db.query(model).delete(synchronize_session=False)
        if "app_settings" in backup.data.model_fields_set and backup.data.app_settings is not None:
            db.query(AppSetting).delete(synchronize_session=False)

        data = backup.data
        transaction_kinds_by_category: dict[str, set[str]] = {}
        for transaction in data.transactions:
            if transaction.kind in {"income", "expense"} and transaction.category:
                transaction_kinds_by_category.setdefault(transaction.category, set()).add(transaction.kind)
        category_rows = []
        for category in data.categories:
            row = category.model_dump()
            if "kind" not in category.model_fields_set:
                kinds = transaction_kinds_by_category.get(category.name, set())
                row["kind"] = next(iter(kinds)) if len(kinds) == 1 else "both"
            category_rows.append(row)
        category_rows_by_id = {row["id"]: row for row in category_rows}
        explicit_category_kinds = {
            category.id for category in data.categories if "kind" in category.model_fields_set
        }
        children_by_parent: dict[int, list[dict]] = {}
        for row in category_rows:
            if row["parent_id"] is not None:
                children_by_parent.setdefault(row["parent_id"], []).append(row)
        for parent_id, children in children_by_parent.items():
            parent = category_rows_by_id.get(parent_id)
            if parent is None or parent_id in explicit_category_kinds or parent["name"] in transaction_kinds_by_category:
                continue
            child_kinds = {child["kind"] for child in children}
            if len(child_kinds) == 1 and child_kinds != {"both"}:
                parent["kind"] = child_kinds.pop()
        db.add_all([Account(**row.model_dump()) for row in data.accounts])
        db.add_all([Category(**row) for row in category_rows])
        db.add_all([BankStatementImport(**row.model_dump()) for row in data.bank_statement_imports])
        db.add_all([PortfolioAsset(**row.model_dump()) for row in data.portfolio_assets])
        db.add_all([Transaction(**row.model_dump()) for row in data.transactions])
        if "app_settings" in data.model_fields_set and data.app_settings is not None:
            db.add_all([
                AppSetting(key=key, value=value)
                for key, value in data.app_settings.items()
            ])
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {
        "imported": {
            "accounts": len(data.accounts),
            "categories": len(data.categories),
            "bank_statement_imports": len(data.bank_statement_imports),
            "portfolio_assets": len(data.portfolio_assets),
            "transactions": len(data.transactions),
            "app_settings": len(data.app_settings or {}),
        },
        "broker_token_included": False,
    }


@app.get("/api/summary")
def summary(db: Session = Depends(get_db)):
    transactions = db.query(Transaction).all()
    income = sum(t.amount for t in transactions if t.kind == "income")
    expense = abs(sum(t.amount for t in transactions if t.kind == "expense"))
    assets = db.query(PortfolioAsset).all()
    accounts = db.query(Account).all()
    account_balance = sum(account.balance for account in accounts if account.include_in_total)
    portfolio = sum(a.quantity * a.current_price for a in assets)
    invested = sum(a.quantity * a.avg_price for a in assets)
    return {
        "balance": account_balance,
        "income": income,
        "expense": expense,
        "savings": income - expense,
        "portfolio": portfolio,
        "portfolio_profit": portfolio - invested,
        "portfolio_profit_percent": ((portfolio / invested) - 1) * 100 if invested else 0,
    }


@app.get("/api/exchange-rate/usd")
def usd_exchange_rate():
    try:
        request = Request(
            "https://www.cbr.ru/scripts/XML_daily.asp",
            headers={"User-Agent": "SablinFinance/1.0"},
        )
        with urlopen(request, timeout=10) as response:
            document = ElementTree.fromstring(response.read())
    except (URLError, TimeoutError, OSError, ElementTree.ParseError) as error:
        raise HTTPException(status_code=502, detail="Не удалось загрузить курс USD с сайта ЦБ РФ") from error

    usd = next(
        (item for item in document.findall("Valute") if item.findtext("CharCode") == "USD"),
        None,
    )
    if usd is None:
        raise HTTPException(status_code=502, detail="В ответе ЦБ РФ нет курса USD")
    nominal_text = usd.findtext("Nominal")
    value_text = usd.findtext("Value")
    if not nominal_text or not value_text:
        raise HTTPException(status_code=502, detail="ЦБ РФ вернул неполные данные о курсе USD")
    try:
        nominal = float(nominal_text)
        value = float(value_text.replace(",", "."))
        if nominal <= 0 or value <= 0:
            raise ValueError("Invalid USD rate")
    except ValueError as error:
        raise HTTPException(status_code=502, detail="ЦБ РФ вернул некорректный курс USD") from error
    return {
        "currency": "USD",
        "rate_rub": value / nominal,
        "date": document.attrib.get("Date"),
    }


@app.get("/api/transactions")
def transactions(db: Session = Depends(get_db)):
    return db.query(Transaction).order_by(Transaction.date.desc()).all()


@app.get("/api/categories")
def categories(db: Session = Depends(get_db)):
    return db.query(Category).order_by(Category.parent_id.asc(), Category.name.asc()).all()


@app.post("/api/categories", status_code=201)
def create_category(payload: CategoryCreate, db: Session = Depends(get_db)):
    category_data = payload.model_dump()
    category_data["name"] = payload.name.strip()
    if not category_data["name"]:
        raise HTTPException(status_code=400, detail="Название категории не может быть пустым")
    if db.query(Category).filter(Category.name == category_data["name"]).first():
        raise HTTPException(status_code=409, detail="Категория с таким названием уже существует")
    if payload.parent_id is not None:
        parent = db.query(Category).filter(Category.id == payload.parent_id).first()
        if parent is None:
            raise HTTPException(status_code=404, detail="Parent category not found")
        category_data["color"] = parent.color
        category_data["kind"] = parent.kind
    category = Category(**category_data)
    db.add(category)
    db.commit()
    db.refresh(category)
    return category


@app.patch("/api/categories/{category_id}")
def update_category(category_id: int, payload: CategoryUpdate, db: Session = Depends(get_db)):
    category = db.query(Category).filter(Category.id == category_id).first()
    if category is None:
        raise HTTPException(status_code=404, detail="Category not found")

    old_name = category.name
    new_name = payload.name.strip() if payload.name is not None else old_name
    if not new_name:
        raise HTTPException(status_code=400, detail="Название категории не может быть пустым")
    if new_name != old_name:
        duplicate_name = db.query(Category).filter(Category.name == new_name).first()
        if duplicate_name is not None:
            raise HTTPException(status_code=409, detail="Категория с таким названием уже существует")
        duplicate_old_name = db.query(Category).filter(
            Category.name == old_name,
            Category.id != category_id,
        ).first()
        if duplicate_old_name is not None:
            raise HTTPException(status_code=409, detail="Нельзя переименовать категорию с неоднозначным названием")

    parent = None
    if category.parent_id is not None:
        parent = db.query(Category).filter(Category.id == category.parent_id).first()
        if parent is None:
            raise HTTPException(status_code=409, detail="Parent category not found")
    new_kind = parent.kind if parent is not None else payload.kind or category.kind

    children = db.query(Category).filter(Category.parent_id == category_id).all() if parent is None else []
    if new_kind != "both":
        transaction_kind = "expense" if new_kind == "investment" else new_kind
        category_names = [category.name, *(child.name for child in children)]
        incompatible_transaction = db.query(Transaction).filter(
            Transaction.category.in_(category_names),
            Transaction.kind.in_(["income", "expense"]),
            Transaction.kind != transaction_kind,
        ).first()
        if incompatible_transaction is not None:
            raise HTTPException(
                status_code=409,
                detail="Сначала исправьте тип существующих операций в этой категории",
            )

    if new_name != old_name:
        db.query(Transaction).filter(Transaction.category == old_name).update(
            {Transaction.category: new_name},
            synchronize_session=False,
        )
    category.name = new_name
    category.kind = new_kind
    if parent is None:
        for child in children:
            child.kind = new_kind
    db.commit()
    db.refresh(category)
    return category


@app.delete("/api/categories/{category_id}")
def delete_category(category_id: int, db: Session = Depends(get_db)):
    category = db.query(Category).filter(Category.id == category_id).first()
    if category is None:
        raise HTTPException(status_code=404, detail="Category not found")
    reassigned = db.query(Transaction).filter(Transaction.category == category.name).update(
        {Transaction.category: ""},
        synchronize_session=False,
    )
    db.query(Category).filter(Category.parent_id == category_id).update(
        {Category.parent_id: category.parent_id},
        synchronize_session=False,
    )
    db.delete(category)
    db.commit()
    return {"deleted": True, "reassigned_transactions": reassigned}


def effective_category_kind(db: Session, category: Category) -> str:
    if category.kind != "both":
        return category.kind

    def observed_kind(name: str) -> str | None:
        used_kinds = {
            row[0]
            for row in db.query(Transaction.kind)
            .filter(Transaction.category == name, Transaction.kind.in_(["income", "expense"]))
            .distinct()
            .all()
        }
        return next(iter(used_kinds)) if len(used_kinds) == 1 else "both" if used_kinds else None

    observed = observed_kind(category.name)
    if observed is not None:
        return observed

    if category.parent_id is not None:
        parent = db.query(Category).filter(Category.id == category.parent_id).first()
        if parent is not None:
            if parent.kind != "both":
                return parent.kind
            parent_observed = observed_kind(parent.name)
            if parent_observed is not None:
                return parent_observed

        siblings = db.query(Category).filter(
            Category.parent_id == category.parent_id,
            Category.id != category.id,
        ).all()
        sibling_kinds = {
            sibling_kind
            for sibling in siblings
            if (sibling_kind := sibling.kind if sibling.kind != "both" else observed_kind(sibling.name))
            in {"income", "expense", "investment"}
        }
        if len(sibling_kinds) == 1:
            return next(iter(sibling_kinds))
    return "both"


def validate_transaction_category(db: Session, category_name: str, kind: str) -> None:
    if not category_name or kind not in {"income", "expense"}:
        return
    category_options = db.query(Category).filter(Category.name == category_name).all()
    if category_options and not any(
        effective_category_kind(db, category) in {kind, "both"}
        or kind == "expense" and effective_category_kind(db, category) == "investment"
        for category in category_options
    ):
        raise HTTPException(status_code=400, detail="Категория не подходит для выбранного типа операции")


@app.post("/api/transactions", status_code=201)
def create_transaction(payload: TransactionCreate, db: Session = Depends(get_db)):
    data = payload.model_dump()
    validate_transaction_category(db, data["category"], data["kind"])
    account = None
    if data["account_id"] is not None:
        account = db.query(Account).filter(Account.id == data["account_id"]).first()
        if account is None:
            raise HTTPException(status_code=404, detail="Account not found")
    transaction = Transaction(**data)
    db.add(transaction)
    if account is not None:
        account.balance += transaction.amount
    db.commit()
    db.refresh(transaction)
    return transaction


@app.patch("/api/transactions/{transaction_id}")
def update_transaction(transaction_id: int, payload: TransactionUpdate, db: Session = Depends(get_db)):
    transaction = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if transaction.transfer_group_id is not None:
        raise HTTPException(status_code=400, detail="Перевод нельзя редактировать по одной записи")
    update_data = payload.model_dump(exclude_unset=True)
    apply_category_to_imports = update_data.pop("apply_category_to_imports", False)
    new_category = update_data.get("category", transaction.category)
    new_kind = update_data.get("kind", transaction.kind)
    if new_category != transaction.category or new_kind != transaction.kind:
        validate_transaction_category(db, new_category, new_kind)
    new_account_id = update_data.get("account_id", transaction.account_id)
    if new_account_id is not None and db.query(Account).filter(Account.id == new_account_id).first() is None:
        raise HTTPException(status_code=404, detail="Account not found")
    old_account_id = transaction.account_id
    old_amount = transaction.amount
    for key, value in update_data.items():
        setattr(transaction, key, value)

    if old_account_id != transaction.account_id or old_amount != transaction.amount:
        if old_account_id is not None:
            old_account = db.query(Account).filter(Account.id == old_account_id).first()
            if old_account is not None:
                old_account.balance -= old_amount
        if transaction.account_id is not None:
            new_account = db.query(Account).filter(Account.id == transaction.account_id).first()
            new_account.balance += transaction.amount

    if apply_category_to_imports and payload.category and transaction.bank_import_id is not None:
        db.query(Transaction).filter(
            Transaction.id != transaction.id,
            Transaction.title == transaction.title,
            Transaction.bank_import_id.isnot(None),
            Transaction.category.in_(["", "Без категории"]),
        ).update(
            {Transaction.category: payload.category},
            synchronize_session=False,
        )
    db.commit()
    db.refresh(transaction)
    return transaction


@app.post("/api/transactions/bulk")
def bulk_update_transactions(payload: TransactionBulkUpdate, db: Session = Depends(get_db)):
    transactions = db.query(Transaction).filter(Transaction.id.in_(payload.ids)).all()
    if payload.category is not None:
        for transaction in transactions:
            validate_transaction_category(db, payload.category, transaction.kind)
    if payload.account_id is not None:
        new_account = db.query(Account).filter(Account.id == payload.account_id).first()
        if new_account is None:
            raise HTTPException(status_code=404, detail="Account not found")
        if any(transaction.transfer_group_id is not None for transaction in transactions):
            raise HTTPException(status_code=400, detail="Нельзя изменить счёт перевода массовым действием")
    for transaction in transactions:
        if payload.category is not None:
            transaction.category = payload.category
        if payload.account_id is not None and transaction.account_id != payload.account_id:
            if transaction.account_id is not None:
                old_account = db.query(Account).filter(Account.id == transaction.account_id).first()
                if old_account is not None:
                    old_account.balance -= transaction.amount
            new_account.balance += transaction.amount
            transaction.account_id = payload.account_id
        if payload.checked is not None:
            transaction.checked = payload.checked
    db.commit()
    return {"updated": len(transactions)}


@app.post("/api/transactions/bulk-delete")
def bulk_delete_transactions(payload: TransactionBulkUpdate, db: Session = Depends(get_db)):
    transactions = db.query(Transaction).filter(Transaction.id.in_(payload.ids)).all()
    deleted_ids = set()
    for transaction in transactions:
        if transaction.id in deleted_ids:
            continue
        if transaction.transfer_group_id is None:
            related_transactions = [transaction]
        else:
            related_transactions = db.query(Transaction).filter(
                Transaction.transfer_group_id == transaction.transfer_group_id
            ).all()
        for related in related_transactions:
            if related.account_id is not None:
                account = db.query(Account).filter(Account.id == related.account_id).first()
                if account is not None:
                    account.balance -= related.amount
            deleted_ids.add(related.id)
            db.delete(related)
    db.commit()
    return {"deleted": len(deleted_ids)}


@app.delete("/api/transactions/{transaction_id}", status_code=204)
def delete_transaction(transaction_id: int, db: Session = Depends(get_db)):
    transaction = db.query(Transaction).filter(Transaction.id == transaction_id).first()
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    if transaction.transfer_group_id is None:
        if transaction.account_id is not None:
            account = db.query(Account).filter(Account.id == transaction.account_id).first()
            if account is not None:
                account.balance -= transaction.amount
        db.delete(transaction)
    else:
        transfer_transactions = db.query(Transaction).filter(
            Transaction.transfer_group_id == transaction.transfer_group_id
        ).all()
        for transfer_transaction in transfer_transactions:
            account = db.query(Account).filter(Account.id == transfer_transaction.account_id).first()
            if account is not None:
                account.balance -= transfer_transaction.amount
            db.delete(transfer_transaction)
    db.commit()
    return None


@app.get("/api/assets")
def assets(db: Session = Depends(get_db)):
    return db.query(PortfolioAsset).all()


@app.post("/api/assets", status_code=201)
def create_asset(payload: AssetCreate, db: Session = Depends(get_db)):
    asset = PortfolioAsset(**payload.model_dump())
    db.add(asset)
    db.commit()
    db.refresh(asset)
    return asset


@app.get("/api/accounts")
def accounts(db: Session = Depends(get_db)):
    return db.query(Account).order_by(Account.sort_order, Account.id).all()


@app.post("/api/accounts", status_code=201)
def create_account(payload: AccountCreate, db: Session = Depends(get_db)):
    if payload.is_primary:
        db.query(Account).update({Account.is_primary: False}, synchronize_session=False)
    max_sort_order = db.query(func.max(Account.sort_order)).scalar() or 0
    account = Account(**payload.model_dump(), sort_order=max_sort_order + 1)
    db.add(account)
    db.commit()
    db.refresh(account)
    return account


@app.post("/api/accounts/reorder")
def reorder_accounts(payload: AccountOrderUpdate, db: Session = Depends(get_db)):
    all_accounts = db.query(Account).all()
    accounts_by_id = {account.id: account for account in all_accounts}
    if len(payload.account_ids) != len(accounts_by_id) or set(payload.account_ids) != set(accounts_by_id):
        raise HTTPException(status_code=400, detail="Порядок должен включать все существующие счета ровно один раз")
    for sort_order, account_id in enumerate(payload.account_ids):
        accounts_by_id[account_id].sort_order = sort_order
    db.commit()
    return db.query(Account).order_by(Account.sort_order, Account.id).all()


@app.get("/api/broker/status")
def broker_status(db: Session = Depends(get_db)):
    credential = db.query(BrokerCredential).filter(BrokerCredential.id == 1).first()
    return {
        "configured": credential is not None,
        "updated_at": credential.updated_at if credential is not None else None,
    }


@app.post("/api/broker/token")
def save_broker_token(payload: BrokerTokenCreate, db: Session = Depends(get_db)):
    token = payload.token.get_secret_value().strip()
    if not token:
        raise HTTPException(status_code=400, detail="Введите токен T-Invest")
    try:
        encrypted_token = encrypt_secret(token)
    except SecretStorageError:
        raise HTTPException(status_code=500, detail="Не удалось зашифровать токен Windows DPAPI") from None
    credential = db.query(BrokerCredential).filter(BrokerCredential.id == 1).first()
    if credential is None:
        credential = BrokerCredential(id=1, encrypted_token=encrypted_token)
        db.add(credential)
    else:
        credential.encrypted_token = encrypted_token
        credential.updated_at = datetime.utcnow()
    db.commit()
    db.refresh(credential)
    return {"configured": True, "updated_at": credential.updated_at}


@app.delete("/api/broker/token")
def delete_broker_token(db: Session = Depends(get_db)):
    credential = db.query(BrokerCredential).filter(BrokerCredential.id == 1).first()
    if credential is not None:
        db.delete(credential)
        db.commit()
    return {"configured": False}


@app.get("/api/broker/portfolio")
def broker_portfolio(db: Session = Depends(get_db)):
    credential = db.query(BrokerCredential).filter(BrokerCredential.id == 1).first()
    if credential is None:
        raise HTTPException(status_code=409, detail="Сначала сохраните токен T-Invest в настройках")
    try:
        token = decrypt_secret(credential.encrypted_token)
    except SecretStorageError:
        raise HTTPException(status_code=500, detail="Не удалось расшифровать токен Windows DPAPI для этого пользователя") from None
    portfolio = load_tinvest_portfolio(token)
    return {
        **portfolio,
        "fetched_at": datetime.utcnow(),
    }


@app.get("/api/broker/operations")
def broker_operations(db: Session = Depends(get_db)):
    credential = db.query(BrokerCredential).filter(BrokerCredential.id == 1).first()
    if credential is None:
        raise HTTPException(status_code=409, detail="Сначала сохраните токен T-Invest в настройках")
    try:
        token = decrypt_secret(credential.encrypted_token)
    except SecretStorageError:
        raise HTTPException(status_code=500, detail="Не удалось расшифровать токен Windows DPAPI для этого пользователя") from None
    return load_tinvest_operations(token)


@app.patch("/api/accounts/{account_id}")
def update_account(account_id: int, payload: AccountUpdate, db: Session = Depends(get_db)):
    account = db.query(Account).filter(Account.id == account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    if payload.is_primary is True:
        db.query(Account).filter(Account.id != account.id).update(
            {Account.is_primary: False},
            synchronize_session=False,
        )
    update_data = payload.model_dump(exclude_unset=True)
    create_adjustment = update_data.pop("create_adjustment", False)
    previous_balance = account.balance
    for key, value in update_data.items():
        setattr(account, key, value)
    adjustment = None
    difference = account.balance - previous_balance
    if create_adjustment and abs(difference) > 1e-9:
        adjustment = Transaction(
            title="Корректировка баланса",
            category="",
            amount=difference,
            kind="income" if difference > 0 else "expense",
            date=datetime.utcnow(),
            account_id=account.id,
        )
        db.add(adjustment)
    db.commit()
    db.refresh(account)
    if adjustment is not None:
        db.refresh(adjustment)
        return {"account": account, "transaction": adjustment}
    return account


@app.post("/api/accounts/transfer")
def transfer_between_accounts(payload: TransferCreate, db: Session = Depends(get_db)):
    source = db.query(Account).filter(Account.id == payload.from_account_id).first()
    target = db.query(Account).filter(Account.id == payload.to_account_id).first()
    if not source or not target:
        raise HTTPException(status_code=404, detail="Account not found")
    if source.id == target.id:
        raise HTTPException(status_code=400, detail="Выберите разные счета")
    if payload.amount <= 0 or payload.rate <= 0:
        raise HTTPException(status_code=400, detail="Некорректная сумма или курс")
    debt_account = None
    if payload.debt_type != "none":
        if payload.debt_account_id is None:
            raise HTTPException(status_code=400, detail="Выберите счёт долга")
        debt_account = db.query(Account).filter(Account.id == payload.debt_account_id).first()
        if debt_account is None:
            raise HTTPException(status_code=404, detail="Счёт долга не найден")
        if debt_account.id in {source.id, target.id}:
            raise HTTPException(status_code=400, detail="Счёт долга должен отличаться от счетов перевода")

    target_amount = payload.amount * payload.rate
    source.balance -= payload.amount
    target.balance += target_amount
    transfer_group_id = uuid4().hex
    now = payload.date or datetime.utcnow()
    source_transaction = Transaction(
        title=f"Перевод на «{target.name}»",
        category="Переводы",
        amount=-payload.amount,
        kind="transfer",
        date=now,
        account_id=source.id,
        transfer_group_id=transfer_group_id,
    )
    target_transaction = Transaction(
        title=f"Перевод со счёта «{source.name}»",
        category="Переводы",
        amount=target_amount,
        kind="transfer",
        date=now,
        account_id=target.id,
        transfer_group_id=transfer_group_id,
    )
    transfer_transactions = [source_transaction, target_transaction]
    if debt_account is not None:
        debt_amount = -payload.amount if payload.debt_type == "debt" else payload.amount
        debt_account.balance += debt_amount
        transfer_transactions.append(Transaction(
            title=f"{'Долг' if payload.debt_type == 'debt' else 'Возврат долга'} по переводу",
            category="Переводы",
            amount=debt_amount,
            kind="transfer",
            date=now,
            account_id=debt_account.id,
            transfer_group_id=transfer_group_id,
        ))
    db.add_all(transfer_transactions)
    db.flush()
    db.commit()
    for account in {source.id: source, target.id: target, **({debt_account.id: debt_account} if debt_account else {})}.values():
        db.refresh(account)
    for transfer_transaction in transfer_transactions:
        db.refresh(transfer_transaction)
    return {
        "from": source,
        "to": target,
        "debt": debt_account,
        "accounts": list({account.id: account for account in (source, target, debt_account) if account is not None}.values()),
        "transactions": transfer_transactions,
    }


@app.post("/api/accounts/reconcile")
def reconcile_account(payload: ReconcileCreate, db: Session = Depends(get_db)):
    account = db.query(Account).filter(Account.id == payload.account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    difference = payload.real_balance - account.balance
    account.balance = payload.real_balance
    if abs(difference) > 1e-9:
        adjustment = Transaction(
            title="Корректировка баланса",
            category="",
            amount=difference,
            kind="income" if difference > 0 else "expense",
            date=datetime.utcnow(),
            account_id=account.id,
        )
        db.add(adjustment)
    else:
        adjustment = None
    db.commit()
    db.refresh(account)
    if adjustment is not None:
        db.refresh(adjustment)
    return {"account": account, "transaction": adjustment}


@app.delete("/api/accounts/{account_id}", status_code=204)
def delete_account(account_id: int, db: Session = Depends(get_db)):
    account = db.query(Account).filter(Account.id == account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Account not found")
    imports = db.query(BankStatementImport).filter(BankStatementImport.account_id == account.id).all()
    import_ids = [statement.id for statement in imports]
    transactions_query = db.query(Transaction).filter(Transaction.account_id == account.id)
    if import_ids:
        transactions_query = db.query(Transaction).filter(
            (Transaction.account_id == account.id) | (Transaction.bank_import_id.in_(import_ids))
        )
    transactions_query.delete(synchronize_session=False)
    for statement in imports:
        db.delete(statement)
    db.delete(account)
    db.commit()
    return None


@app.post("/api/bank/import", status_code=201)
def import_bank_operations(payload: list[BankOperationCreate], db: Session = Depends(get_db)):
    created = []
    for item in payload:
        kind = "income" if item.amount >= 0 else "expense"
        transaction = Transaction(
            title=item.title,
            category=item.category,
            amount=item.amount,
            kind=kind,
            date=item.date,
        )
        db.add(transaction)
        created.append(transaction)
    db.commit()
    for transaction in created:
        db.refresh(transaction)
    return created


@app.post("/api/bank/import/pdf")
async def import_tbank_pdf(
    file: UploadFile = File(...),
    account_id: int = Form(...),
    db: Session = Depends(get_db),
):
    if not file.filename or not file.filename.lower().endswith(".pdf"):
        raise HTTPException(status_code=400, detail="Нужен PDF-файл")

    pdf_bytes = await file.read()
    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="Файл пуст")
    if len(pdf_bytes) > 50 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="PDF-файл слишком большой")

    account = db.query(Account).filter(Account.id == account_id).first()
    if account is None:
        raise HTTPException(status_code=404, detail="Account not found")

    operations, account_number, _bank_name, balance = parse_tbank_pdf(pdf_bytes)
    if not operations:
        raise HTTPException(
            status_code=422,
            detail="Не удалось распознать операции Т-Банка в PDF",
        )

    previous_balance = account.balance
    if balance is not None:
        account.balance = balance

    created = []
    skipped = 0
    for item in operations:
        duplicate = db.query(Transaction).filter(
            Transaction.title == item["title"],
            Transaction.amount == item["amount"],
            Transaction.date == item["date"],
            Transaction.account_id == account.id,
        ).first()
        if duplicate:
            skipped += 1
            continue
        transaction = Transaction(
            title=item["title"],
            category=item["category"],
            amount=item["amount"],
            kind="income" if item["amount"] >= 0 else "expense",
            date=item["date"],
            account_id=account.id,
        )
        db.add(transaction)
        created.append(transaction)

    statement = BankStatementImport(
        account_id=account.id,
        file_name=re.split(r"[\\/]", file.filename or "Выписка.pdf")[-1],
        parsed=len(operations),
        created=len(created),
        skipped=skipped,
        previous_balance=previous_balance if balance is not None else None,
        resulting_balance=balance,
        period_start=min((item["date"] for item in operations), default=None),
        period_end=max((item["date"] for item in operations), default=None),
    )
    db.add(statement)
    db.flush()
    for transaction in created:
        transaction.bank_import_id = statement.id

    db.commit()
    for transaction in created:
        db.refresh(transaction)
    db.refresh(account)
    db.refresh(statement)

    return {
        "account_number": account_number,
        "balance": balance,
        "parsed": len(operations),
        "created": len(created),
        "skipped": skipped,
        "account": account,
        "import": statement,
        "transactions": created,
    }


@app.get("/api/accounts/{account_id}/imports")
def account_statement_imports(account_id: int, db: Session = Depends(get_db)):
    account = db.query(Account).filter(Account.id == account_id).first()
    if account is None:
        raise HTTPException(status_code=404, detail="Account not found")
    return (
        db.query(BankStatementImport)
        .filter(BankStatementImport.account_id == account.id)
        .order_by(BankStatementImport.imported_at.desc(), BankStatementImport.id.desc())
        .all()
    )


@app.delete("/api/bank/imports/{import_id}")
def delete_bank_statement_import(import_id: int, db: Session = Depends(get_db)):
    statement = db.query(BankStatementImport).filter(BankStatementImport.id == import_id).first()
    if statement is None:
        raise HTTPException(status_code=404, detail="Import not found")
    account = db.query(Account).filter(Account.id == statement.account_id).first()

    latest_balance_import = (
        db.query(BankStatementImport)
        .filter(
            BankStatementImport.account_id == statement.account_id,
            BankStatementImport.resulting_balance.isnot(None),
        )
        .order_by(BankStatementImport.imported_at.desc(), BankStatementImport.id.desc())
        .first()
    )
    deleted_transactions = (
        db.query(Transaction)
        .filter(Transaction.bank_import_id == statement.id)
        .delete(synchronize_session=False)
    )
    if (
        account is not None
        and latest_balance_import is not None
        and latest_balance_import.id == statement.id
        and account.balance == statement.resulting_balance
        and statement.previous_balance is not None
    ):
        account.balance = statement.previous_balance

    db.delete(statement)
    db.commit()
    if account is not None:
        db.refresh(account)
    return {
        "deleted_transactions": deleted_transactions,
        "account": account,
    }
