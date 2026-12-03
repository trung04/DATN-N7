import json
from app.core.exceptions import Conflict, NotFound

class PlaceRepository:
    def place_display_metadata(self, place_ids):
        ids = list(dict.fromkeys(place_ids))[:420]
        if not ids:
            return {}
        fields = ('image_url', 'rating', 'review_count', 'address', 'description')
        with self.connection() as db:
            rows = db.execute('SELECT id,data FROM places WHERE id IN (' + ','.join('?' for _ in ids) + ')', ids)
            return {row['id']: {key: value for key, value in json.loads(row['data']).items() if key in fields} for row in rows}

    def places(self):
        with self.connection() as db:
            return [dict(row) for row in db.execute("SELECT * FROM places ORDER BY id")]

    def place(self, place_id):
        with self.connection() as db:
            row = db.execute("SELECT * FROM places WHERE id=?", (place_id,)).fetchone()
        if row is None:
            raise NotFound("Không tìm thấy địa điểm")
        return dict(row)

    def reviews(self, place_id):
        with self.connection() as db:
            rows = db.execute("SELECT data FROM reviews WHERE place_id=?", (place_id,))
            return [json.loads(row[0]) for row in rows]

    def save_reviews(self, reviews):
        with self.connection() as db:
            for review in reviews:
                if not db.execute("SELECT 1 FROM places WHERE id=?", (review.place_id,)).fetchone():
                    raise NotFound(f"Không tìm thấy địa điểm {review.place_id}")
                old = db.execute("SELECT place_id,data FROM reviews WHERE id=?", (review.review_id,)).fetchone()
                if old and old[0] != review.place_id:
                    raise Conflict("review_id không thể chuyển sang địa điểm khác")
                if old and old[1] == review.model_dump_json():
                    continue
                db.execute("INSERT INTO reviews VALUES (?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
                           (review.review_id, review.place_id, review.model_dump_json()))
                # Factual vectors do not depend on opinion text.

    def get_place_vectors(self, model: str):
        with self.connection() as db:
            rows = db.execute("SELECT place_id, vector FROM place_vectors WHERE model=?", (model,)).fetchall()
            return {r[0]: json.loads(r[1]) for r in rows}

    def save_place_vectors(self, model: str, vectors: dict):
        with self.connection() as db:
            db.executemany(
                "INSERT INTO place_vectors(place_id, model, vector) VALUES(?, ?, ?) ON CONFLICT(place_id, model) DO UPDATE SET vector=excluded.vector",
                [(pid, model, json.dumps(vec)) for pid, vec in vectors.items()]
            )


