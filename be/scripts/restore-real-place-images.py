"""Remove generated art; request real source thumbnails at usable resolution.
Same source panorama/photo identifiers are preserved. No invented photographs.
"""
import json,re,subprocess
from pathlib import Path
from urllib.parse import urlsplit,parse_qsl,urlencode,urlunsplit

args=['docker','exec','-i','datn-n7-postgres-1','psql','-X','-q','-v','ON_ERROR_STOP=1','-U','tourism','-d','tourism_db','-At']
def sql(text):
    r=subprocess.run(args,input=text.encode(),capture_output=True)
    if r.returncode:raise RuntimeError(r.stderr.decode(errors='replace')[-1200:])
    return r.stdout.decode()
rows=json.loads(sql("SELECT json_agg(json_build_object('id',id,'url',image_url)) FROM images WHERE deleted_at IS NULL AND storage_provider='EXTERNAL';"))
quote=lambda s:"'"+s.replace("'","''")+"'"
changes=[]
for row in rows:
    url=row['url'] or '';parsed=urlsplit(url);new=url
    if parsed.hostname=='streetviewpixels-pa.googleapis.com':
        query=dict(parse_qsl(parsed.query));query.update(w='1200',h='800')
        new=urlunsplit((parsed.scheme,parsed.netloc,parsed.path,urlencode(query),parsed.fragment))
    elif parsed.hostname and parsed.hostname.endswith('googleusercontent.com') and re.search(r'=w\d+',url):
        match=re.search(r'=w(\d+)(?:-h(\d+))?',url)
        if match and int(match[1])<1000:new=re.sub(r'=w\d+(?:-h\d+)?','=w1200-h800',url,count=1)
    if new!=url:changes.append({**row,'new_url':new})
backup=Path(__file__).resolve().parents[1]/'generated_files'/'real-image-url-backup.json'
backup.write_text(json.dumps(changes,ensure_ascii=False,indent=2),encoding='utf-8')
statements=['BEGIN;',"DELETE FROM place_images WHERE image_id IN (SELECT id FROM images WHERE source_provider='APP_ILLUSTRATION');",
            "DELETE FROM images WHERE source_provider='APP_ILLUSTRATION';"]
original=Path(__file__).resolve().parents[1]/'generated_files'/'image-repair-backup.json'
if original.exists():
    for place in json.loads(original.read_text(encoding='utf-8'))['changes']:
        for image in place['images']:
            statements.append(f"UPDATE place_images SET image_order={int(image['order'])} WHERE id={quote(image['link_id'])} AND image_order>=10000;")
for row in changes:
    statements.append(f"UPDATE images SET image_url={quote(row['new_url'])},updated_at=now() WHERE id={quote(row['id'])} AND NOT EXISTS(SELECT 1 FROM images WHERE image_url={quote(row['new_url'])} AND deleted_at IS NULL);")
statements.append('COMMIT;');sql('\n'.join(statements))
print(json.dumps({'upgraded_real_source_urls':len(changes),'removed_generated_art':True}))
