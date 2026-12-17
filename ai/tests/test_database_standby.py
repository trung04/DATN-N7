import os
import unittest
from contextlib import contextmanager
from unittest.mock import patch,Mock
import psycopg
import app.database.factory as factory


class StandbyTests(unittest.TestCase):
    def setUp(self):factory._standalone_selection=None
    def tearDown(self):factory._standalone_selection=None
    def fake_store(self,dsn):
        store=Mock();store.dsn=dsn
        @contextmanager
        def connection():
            db=Mock();db.execute.return_value.fetchone.return_value=['true'];yield db
        store.connection=connection
        return store
    def test_outage_selects_verified_standby_and_pins_followup_stores(self):
        with patch('psycopg.connect',side_effect=psycopg.OperationalError('unreachable')) as probe:
            one=factory._standalone_with_backup('host=remote dbname=ai','host=local dbname=ai',self.fake_store)
            two=factory._standalone_with_backup('host=remote dbname=ai','host=local dbname=ai',self.fake_store)
        self.assertEqual(one.dsn,'host=local dbname=ai');self.assertEqual(two.dsn,one.dsn)
        self.assertEqual(probe.call_count,1)
    def test_healthy_primary_remains_selected(self):
        with patch('psycopg.connect'):
            result=factory._standalone_with_backup('host=remote dbname=ai','host=local dbname=ai',self.fake_store)
        self.assertIn('host=remote',result.dsn)
    def test_unverified_backup_is_rejected(self):
        def unready(dsn):
            store=self.fake_store(dsn)
            @contextmanager
            def connection():
                db=Mock();db.execute.return_value.fetchone.return_value=None;yield db
            store.connection=connection;return store
        with patch('psycopg.connect',side_effect=psycopg.OperationalError('unreachable')):
            with self.assertRaises(RuntimeError):factory._standalone_with_backup('host=remote','host=local',unready)
        self.assertIsNone(factory._standalone_selection)
    def test_auth_error_does_not_silently_switch_databases(self):
        with patch('psycopg.connect',side_effect=psycopg.errors.InvalidPassword('bad credentials')):
            with self.assertRaises(psycopg.OperationalError):
                factory._standalone_with_backup('host=remote','host=local',self.fake_store)
