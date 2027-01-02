import unittest
from unittest.mock import patch

from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import main
from database import Base
from models import AppSetting


class AppSettingsTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite://",
            connect_args={"check_same_thread": False},
            poolclass=StaticPool,
        )
        Base.metadata.create_all(bind=self.engine)
        self.db = sessionmaker(bind=self.engine)()

    def tearDown(self):
        self.db.close()
        Base.metadata.drop_all(bind=self.engine)
        self.engine.dispose()

    def test_legacy_import_is_idempotent_and_never_overwrites_existing_data(self):
        original_goals = [{"id": "goal-1", "name": "Путешествие"}]
        payload = main.AppDataMigration(
            goals=original_goals,
            budget_plans={"2027": {}},
            monthly_budget=None,
            confirmed_no_spend_days=["2027-01-01"],
        )

        result = main.import_legacy_app_data(payload, self.db)

        self.assertEqual(set(result["imported"]), {
            "goals",
            "budget_plans",
            "monthly_budget",
            "confirmed_no_spend_days",
        })
        self.assertEqual(result["settings"]["goals"], original_goals)
        self.assertIsNone(self.db.get(AppSetting, "monthly_budget").value)
        self.assertTrue(result["initialized"]["monthly_budget"])

        repeated = main.import_legacy_app_data(
            main.AppDataMigration(goals=original_goals),
            self.db,
        )
        self.assertEqual(repeated["unchanged"], ["goals"])
        self.assertEqual(repeated["conflicts"], [])

        conflicting = main.import_legacy_app_data(
            main.AppDataMigration(goals=[{"id": "different", "name": "Не заменять"}]),
            self.db,
        )
        self.assertEqual(conflicting["conflicts"], ["goals"])
        self.assertEqual(conflicting["settings"]["goals"], original_goals)

    def test_single_setting_updates_are_validated_and_persisted(self):
        result = main.update_app_data(
            "budget_plans",
            main.AppDataValue(value={"2027": {"12": {
                "monthly": 1000,
                "reserveYear": 0,
                "mandatory": False,
                "includeInIncomeTotal": True,
            }}}),
            self.db,
        )

        self.assertEqual(
            result["settings"]["budget_plans"]["2027"]["12"]["monthly"],
            1000,
        )
        with self.assertRaises(HTTPException) as error:
            main.update_app_data("monthly_budget", main.AppDataValue(value=-1), self.db)
        self.assertEqual(error.exception.status_code, 422)

        with self.assertRaises(HTTPException) as error:
            main.update_app_data(
                "confirmed_no_spend_days",
                main.AppDataValue(value=["2027-02-31"]),
                self.db,
            )
        self.assertEqual(error.exception.status_code, 422)

        with self.assertRaises(HTTPException) as error:
            main.update_app_data("not-a-setting", main.AppDataValue(value={}), self.db)
        self.assertEqual(error.exception.status_code, 404)

    def test_deleting_goals_creates_snapshot_before_saving(self):
        existing_goals = [
            {"id": "goal-1", "name": "Путешествие"},
            {"id": "goal-2", "name": "Резерв"},
        ]
        self.db.add(AppSetting(key="goals", value=existing_goals))
        self.db.commit()

        with patch("main.create_database_backup") as create_backup:
            main.update_app_data("goals", main.AppDataValue(value=[existing_goals[0]]), self.db)

        create_backup.assert_called_once_with("before-change", main.DATABASE_PATH)
        self.assertEqual(self.db.get(AppSetting, "goals").value, [existing_goals[0]])

    def test_goal_deletion_is_rejected_if_snapshot_fails(self):
        existing_goals = [{"id": "goal-1", "name": "Путешествие"}]
        self.db.add(AppSetting(key="goals", value=existing_goals))
        self.db.commit()

        with patch("main.create_database_backup", side_effect=OSError("disk unavailable")):
            with self.assertRaises(HTTPException) as error:
                main.update_app_data("goals", main.AppDataValue(value=[]), self.db)

        self.assertEqual(error.exception.status_code, 503)
        self.assertEqual(self.db.get(AppSetting, "goals").value, existing_goals)

    def test_unimported_settings_remain_uninitialized(self):
        result = main.import_legacy_app_data(
            main.AppDataMigration(goals=[]),
            self.db,
        )

        self.assertTrue(result["initialized"]["goals"])
        self.assertFalse(result["initialized"]["budget_plans"])
        self.assertFalse(result["initialized"]["monthly_budget"])
        self.assertFalse(result["initialized"]["confirmed_no_spend_days"])
