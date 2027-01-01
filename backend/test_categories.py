import unittest
from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker

import main
from database import Base
from main import CategoryCreate, CategoryUpdate, TransactionCreate
from models import Category, Transaction


class CategoryTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://")
        Base.metadata.create_all(bind=self.engine)
        self.db = sessionmaker(bind=self.engine)()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        self.engine.dispose()

    def test_subcategory_inherits_parent_type_and_color(self):
        parent = Category(name="Зарплата", color="#10a37f", kind="income")
        self.db.add(parent)
        self.db.commit()

        child = main.create_category(
            CategoryCreate(name="Основная работа", parent_id=parent.id, kind="expense"),
            self.db,
        )

        self.assertEqual(child.kind, "income")
        self.assertEqual(child.color, "#10a37f")

    def test_deleting_category_moves_transactions_to_uncategorized_and_keeps_children(self):
        parent = Category(name="Еда", color="#f43f5e", kind="expense")
        self.db.add(parent)
        self.db.flush()
        child = Category(name="Обеды", parent_id=parent.id, color=parent.color, kind=parent.kind)
        transaction = Transaction(
            title="Обед",
            category=parent.name,
            amount=-500,
            kind="expense",
        )
        self.db.add_all([child, transaction])
        self.db.commit()

        result = main.delete_category(parent.id, self.db)

        self.assertEqual(result["reassigned_transactions"], 1)
        self.assertEqual(self.db.get(Transaction, transaction.id).category, "")
        self.assertIsNone(self.db.get(Category, child.id).parent_id)

    def test_renaming_category_updates_all_matching_transactions(self):
        category = Category(name="Еда", kind="expense")
        transactions = [
            Transaction(title="Обед", category="Еда", amount=-500, kind="expense"),
            Transaction(title="Продукты", category="Еда", amount=-1200, kind="expense"),
        ]
        self.db.add_all([category, *transactions])
        self.db.commit()

        updated = main.update_category(category.id, CategoryUpdate(name="Еда и напитки"), self.db)

        self.assertEqual(updated.name, "Еда и напитки")
        self.assertEqual(
            {transaction.category for transaction in self.db.query(Transaction).all()},
            {"Еда и напитки"},
        )

    def test_changing_parent_type_updates_subcategories(self):
        parent = Category(name="Еда и напитки", kind="both")
        self.db.add(parent)
        self.db.flush()
        child = Category(name="Продукты", parent_id=parent.id, kind="both")
        self.db.add(child)
        self.db.commit()

        main.update_category(parent.id, CategoryUpdate(kind="expense"), self.db)

        self.assertEqual(self.db.get(Category, parent.id).kind, "expense")
        self.assertEqual(self.db.get(Category, child.id).kind, "expense")

    def test_changing_category_type_rejects_incompatible_transactions(self):
        parent = Category(name="Поступления", kind="both")
        self.db.add(parent)
        self.db.flush()
        child = Category(name="Возврат", parent_id=parent.id, kind="both")
        transaction = Transaction(
            title="Возврат покупки",
            category="Возврат",
            amount=100,
            kind="income",
        )
        self.db.add_all([child, transaction])
        self.db.commit()

        with self.assertRaises(HTTPException) as error:
            main.update_category(parent.id, CategoryUpdate(kind="expense"), self.db)

        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(self.db.get(Category, parent.id).kind, "both")
        self.assertEqual(self.db.get(Category, child.id).kind, "both")

    def test_renaming_category_to_existing_name_is_rejected(self):
        original = Category(name="Еда", kind="expense")
        existing = Category(name="Покупки", kind="expense")
        transaction = Transaction(title="Покупка", category="Еда", amount=-100, kind="expense")
        self.db.add_all([original, existing, transaction])
        self.db.commit()

        with self.assertRaises(HTTPException) as error:
            main.update_category(original.id, CategoryUpdate(name="Покупки"), self.db)

        self.assertEqual(error.exception.status_code, 409)
        self.assertEqual(self.db.get(Category, original.id).name, "Еда")
        self.assertEqual(self.db.get(Transaction, transaction.id).category, "Еда")

    def test_transaction_rejects_category_of_other_kind(self):
        self.db.add(Category(name="Зарплата", kind="income"))
        self.db.commit()

        with self.assertRaises(HTTPException) as error:
            main.create_transaction(
                TransactionCreate(
                    title="Продукты",
                    category="Зарплата",
                    amount=-100,
                    kind="expense",
                ),
                self.db,
            )

        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(self.db.query(Transaction).count(), 0)

    def test_investment_category_accepts_expenses_and_rejects_income(self):
        category = Category(name="Инвестиции", kind="investment")
        self.db.add(category)
        self.db.commit()

        expense = main.create_transaction(
            TransactionCreate(
                title="Покупка актива",
                category=category.name,
                amount=-100,
                kind="expense",
            ),
            self.db,
        )

        self.assertEqual(expense.kind, "expense")
        with self.assertRaises(HTTPException) as error:
            main.create_transaction(
                TransactionCreate(
                    title="Доход",
                    category=category.name,
                    amount=100,
                    kind="income",
                ),
                self.db,
            )

        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(self.db.query(Transaction).count(), 1)

    def test_changing_category_type_to_investment_accepts_existing_expenses(self):
        category = Category(name="Портфель", kind="expense")
        transaction = Transaction(
            title="Покупка актива",
            category=category.name,
            amount=-100,
            kind="expense",
        )
        self.db.add_all([category, transaction])
        self.db.commit()

        updated = main.update_category(
            category.id,
            CategoryUpdate(kind="investment"),
            self.db,
        )

        self.assertEqual(updated.kind, "investment")
        self.assertEqual(self.db.get(Transaction, transaction.id).kind, "expense")

    def test_legacy_untyped_category_uses_existing_transaction_types(self):
        category = Category(name="Обеды", kind="both")
        self.db.add(category)
        self.db.add(Transaction(
            title="Обед",
            category=category.name,
            amount=-100,
            kind="expense",
        ))
        self.db.commit()

        with self.assertRaises(HTTPException) as error:
            main.create_transaction(
                TransactionCreate(
                    title="Зарплата",
                    category="Обеды",
                    amount=1000,
                    kind="income",
                ),
                self.db,
            )

        self.assertEqual(error.exception.status_code, 400)
        self.assertEqual(self.db.query(Transaction).count(), 1)

    def test_unused_subcategory_inherits_type_from_expense_siblings(self):
        parent = Category(name="Еда", kind="both")
        self.db.add(parent)
        self.db.flush()
        lunches = Category(name="Обеды", parent_id=parent.id, kind="both")
        groceries = Category(name="Продукты", parent_id=parent.id, kind="both")
        self.db.add_all([lunches, groceries, Transaction(
            title="Покупка продуктов",
            category=groceries.name,
            amount=-100,
            kind="expense",
        )])
        self.db.commit()

        self.assertEqual(main.effective_category_kind(self.db, lunches), "expense")
        with self.assertRaises(HTTPException) as error:
            main.create_transaction(
                TransactionCreate(
                    title="Доход",
                    category=lunches.name,
                    amount=100,
                    kind="income",
                ),
                self.db,
            )
        self.assertEqual(error.exception.status_code, 400)

    def test_startup_migration_classifies_existing_categories_from_transactions(self):
        old_engine = create_engine("sqlite://")
        Base.metadata.create_all(
            bind=old_engine,
            tables=[table for table in Base.metadata.sorted_tables if table.name != "categories"],
        )
        with old_engine.begin() as connection:
            connection.execute(text(
                "CREATE TABLE categories (id INTEGER PRIMARY KEY, name VARCHAR NOT NULL, "
                "parent_id INTEGER, color VARCHAR NOT NULL)"
            ))
            connection.execute(text(
                "INSERT INTO categories (id, name, parent_id, color) VALUES "
                "(1, 'Доходы', NULL, '#10a37f'), (2, 'Зарплата', 1, '#10a37f')"
            ))
            connection.execute(text(
                "INSERT INTO transactions (title, category, amount, kind, date, comment, tags, checked) "
                "VALUES ('Зарплата', 'Зарплата', 1000, 'income', :date, '', '', 0)"
            ), {"date": datetime(2026, 1, 1)})

        original_engine = main.engine
        main.engine = old_engine
        try:
            main.startup()
            with sessionmaker(bind=old_engine)() as db:
                self.assertEqual(db.get(Category, 1).kind, "income")
                self.assertEqual(db.get(Category, 2).kind, "income")
        finally:
            main.engine = original_engine
            old_engine.dispose()


if __name__ == "__main__":
    unittest.main()
