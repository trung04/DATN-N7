"""Build a verified legacy-to-Web POI ID mapping without mutating either database."""

import argparse
import hashlib
import io
import json
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

import psycopg
from dotenv import dotenv_values


TYPE_CATEGORY = {
    "Hotel": "khách sạn",
    "Restaurant": "nhà hàng",
    "Attraction": "điểm tham quan",
}


def normalized(value):
    return " ".join(unicodedata.normalize("NFC", value or "").casefold().split())


def location_key(name, latitude, longitude):
    return normalized(name), round(float(latitude), 6), round(float(longitude), 6)


def reconcile(seed, web_rows):
    web_groups = defaultdict(list)
    for row in web_rows:
        if row["latitude"] is None or row["longitude"] is None:
            continue
        web_groups[location_key(row["name"], row["latitude"], row["longitude"])].append(row)

    mapping = {}
    methods = defaultdict(int)
    unresolved = []
    for item in seed:
        source_id = item["place_id"]
        candidates = web_groups.get(location_key(
            item["name"], item["latitude"], item["longitude"]), [])
        method = "name_coordinates_6dp"
        if len(candidates) > 1:
            label = TYPE_CATEGORY[item["place_type"]]
            candidates = [row for row in candidates if label in {
                normalized(category) for category in row["categories"]}]
            method = "name_coordinates_type_category"
        if len(candidates) != 1:
            unresolved.append({
                "source_id": source_id,
                "name": item["name"],
                "place_type": item["place_type"],
                "matches": len(candidates),
            })
            continue
        mapping[source_id] = candidates[0]["id"]
        methods[method] += 1

    if unresolved:
        raise ValueError(f"Unresolved POIs: {json.dumps(unresolved[:10], ensure_ascii=False)}")
    if len(mapping) != len(seed):
        raise ValueError("Not every seed POI received a canonical ID")
    if len(set(mapping.values())) != len(mapping):
        raise ValueError("Multiple seed POIs mapped to the same Web POI")
    return mapping, dict(methods)


def read_seed(zip_path):
    with zipfile.ZipFile(zip_path) as archive:
        with archive.open("ai-seed/catalog.jsonl") as raw:
            return [json.loads(line) for line in io.TextIOWrapper(raw, encoding="utf-8")]


def read_web_catalog(values):
    connection = psycopg.connect(
        host=values["POSTGRES_HOST"],
        port=int(values.get("POSTGRES_PORT") or 5432),
        dbname=values["POSTGRES_NAME"],
        user=values["POSTGRES_USER"],
        password=values["POSTGRES_PASSWORD"],
        connect_timeout=10,
        options="-c default_transaction_read_only=on",
    )
    try:
        with connection.cursor() as cursor:
            cursor.execute("""
                SELECT p.id::text,p.name,p.latitude::float8,p.longitude::float8,
                    COALESCE(array_agg(pc.name ORDER BY pc.name)
                        FILTER (WHERE pc.id IS NOT NULL),'{}')
                FROM places p
                LEFT JOIN place_category_mappings pcm
                    ON pcm.place_id=p.id AND pcm.deleted_at IS NULL
                LEFT JOIN place_categories pc
                    ON pc.id=pcm.place_category_id AND pc.deleted_at IS NULL
                WHERE p.deleted_at IS NULL AND p.status='ACTIVE'
                GROUP BY p.id
            """)
            return [{
                "id": row[0], "name": row[1], "latitude": row[2],
                "longitude": row[3], "categories": row[4],
            } for row in cursor.fetchall()]
    finally:
        connection.close()


def sha256(path):
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("--web-env-file", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--apply", action="store_true",
                        help="Write the mapping; default only validates and reports")
    args = parser.parse_args()
    if not args.zip.is_file():
        parser.error("Seed ZIP does not exist")
    if not args.web_env_file.is_file():
        parser.error("Web env file does not exist")
    if args.apply and args.output.exists():
        parser.error("Output already exists; remove it explicitly before replacing an audited mapping")

    seed = read_seed(args.zip)
    if len({item["place_id"] for item in seed}) != len(seed):
        parser.error("Seed contains duplicate place_id values")
    mapping, methods = reconcile(seed, read_web_catalog(dotenv_values(args.web_env_file)))
    report = {
        "version": 1,
        "source_zip": str(args.zip.resolve()),
        "source_zip_sha256": sha256(args.zip),
        "source_places": len(seed),
        "canonical_places": len(set(mapping.values())),
        "methods": methods,
        "mapping": mapping,
    }
    if args.apply:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps({key: value for key, value in report.items() if key != "mapping"},
                     ensure_ascii=False, indent=2))
    print("Mapping written" if args.apply else "Dry-run only; mapping not written")


if __name__ == "__main__":
    main()
