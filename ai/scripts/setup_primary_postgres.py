"""Apply AI schema migrations to the existing backend PostgreSQL; no seed/reset."""
import os
from pathlib import Path
import psycopg

with psycopg.connect(os.environ['AI_DATABASE_URL']) as database:
    database.execute('SELECT pg_advisory_xact_lock(823092148)')
    for migration in sorted((Path(__file__).resolve().parents[1]/'migrations').glob('*.sql')):
        database.execute(migration.read_text(encoding='utf-8'))
        print('Applied',migration.name)
