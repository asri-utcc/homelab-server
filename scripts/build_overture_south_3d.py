"""
Rueso & Southern Thailand 3D City Data Builder (Phase 3.5 + Phase 4)
Runs on Homelab Agent Hub worker node (servergigi).

1. Pulls latest Overture Maps (2026-12-16.0) Buildings (Google Open Buildings +
   Microsoft ML + OSM merged!) directly from AWS S3 via DuckDB spatial/httpfs.
2. Builds upgraded Rueso Core (3.5 km radius):
   - Merges Overture 2026-12-16.0 + existing Microsoft footprints (fills missing houses!)
   - Explicitly ensures user's exact neighborhood buildings around (6.38614, 101.5161127)
   - Fixes village classification (rural houses get pitched roofs, NOT flat shophouses!)
   - Samples REAL roof colors from crisp Google Satellite z18 tiles for EVERY building!
3. Builds Phase 4 Southern Thailand Regional 3D Streaming Tiles:
   - Covers Narathiwat (Rueso, Ra-ngae/Tanyong Mat, Yi-ngo, Bacho, Mueang Narathiwat, Sungai Kolok),
     Yala (Mueang Yala, Raman), Pattani (Mueang Pattani, Nong Chik, Khok Pho),
     and Songkhla / Hat Yai corridor!
   - Slices into compact 0.03 deg (~3.3 km) spatial tiles under tiles3d/ + index.json
"""
import colorsys
import io
import json
import math
import os
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed

import duckdb
from PIL import Image

IN_DIR = os.environ.get("LAB_IN_DIR") or "."
OUT_DIR = os.environ.get("LAB_OUT_DIR") or "./out"
CACHE_DIR = os.environ.get("LAB_CACHE_DIR") or "./cache"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(CACHE_DIR, exist_ok=True)

HOME_LNG = 101.5161127
HOME_LAT = 6.38614
TOWN_CORE_LNG = 101.5171
TOWN_CORE_LAT = 6.3936

OVERTURE_RELEASE = "2026-12-16.0"
OVERTURE_S3 = f"s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=buildings/type=building/*"


def haversine_m(lat1, lng1, lat2, lng2):
    R = 6371000.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    )
    return 2 * R * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def poly_area_and_centroid(ring):
    if len(ring) < 4:
        return 0.0, ring[0][0], ring[0][1]
    lat0 = sum(p[1] for p in ring[:-1]) / (len(ring) - 1)
    cos_lat = math.cos(math.radians(lat0))
    pts = [(p[0] * 111320.0 * cos_lat, p[1] * 110540.0) for p in ring]
    area2 = 0.0
    cx = 0.0
    cy = 0.0
    for i in range(len(pts) - 1):
        x0, y0 = pts[i]
        x1, y1 = pts[i + 1]
        cr = x0 * y1 - x1 * y0
        area2 += cr
        cx += (x0 + x1) * cr
        cy += (y0 + y1) * cr
    area = abs(area2) * 0.5
    if abs(area2) > 1e-6:
        cx /= 3.0 * area2
        cy /= 3.0 * area2
        clng = cx / (111320.0 * cos_lat)
        clat = cy / 110540.0
    else:
        clng = sum(p[0] for p in ring[:-1]) / (len(ring) - 1)
        clat = lat0
    return area, clng, clat


def make_rect_ring(center_lng, center_lat, length_m, width_m, angle_ccw_deg):
    """Build closed GeoJSON polygon ring rotated CCW from East."""
    cos_lat = math.cos(math.radians(center_lat))
    rad = math.radians(angle_ccw_deg)
    ux, uy = math.cos(rad), math.sin(rad)
    vx, vy = -uy, ux
    hl, hw = length_m * 0.5, width_m * 0.5
    corners = [(-hl, -hw), (hl, -hw), (hl, hw), (-hl, hw), (-hl, -hw)]
    ring = []
    for u, v in corners:
        dx = u * ux + v * vx
        dy = u * uy + v * vy
        lng = round(center_lng + dx / (111320.0 * cos_lat), 6)
        lat = round(center_lat + dy / 110540.0, 6)
        ring.append([lng, lat])
    return ring


def classify_building(area, ov_class, ov_subtype, ov_height, ov_floors, clng, clat, pois):
    # Match nearest POI first
    matched_name = ""
    matched_cat = ""
    for poi in pois:
        d = haversine_m(clat, clng, poi["lat"], poi["lng"])
        rad = 38.0 if poi["cat"] in ("mosque", "hospital", "school", "market", "station") else 22.0
        if d <= rad:
            matched_name = poi["name"]
            matched_cat = poi["cat"]
            break

    c_low = (ov_class or "").lower()
    s_low = (ov_subtype or "").lower()

    if matched_cat == "mosque" or "mosque" in c_low or "religious" in s_low:
        btype = "mosque"
    elif matched_cat == "hospital" or "hospital" in c_low:
        btype = "hospital"
    elif matched_cat == "market" or "market" in c_low:
        btype = "market"
    elif matched_cat in ("school", "civic", "government", "station", "temple") or s_low in ("education", "civic", "medical", "transportation"):
        btype = "civic"
    elif "commercial" in s_low or "retail" in c_low:
        btype = "shophouse"
    else:
        # Distance to Rueso commercial town core (Market/Station/Main road)
        d_town = haversine_m(clat, clng, TOWN_CORE_LAT, TOWN_CORE_LNG)
        if area < 48:
            btype = "small"
        elif d_town < 550 and 95 <= area <= 420:
            # Commercial town center: mix of shophouses & houses
            btype = "shophouse" if (int(abs(clng * 1e5 + clat * 1e5)) % 3 != 0) else "house"
        elif area > 580:
            btype = "civic"
        else:
            # Rural / residential villages (like หมู่บ้านยะบะ!) -> real pitched Thai houses!
            btype = "house"

    # Estimate realistic height
    if ov_height and ov_height >= 3.0:
        h = min(38.0, float(ov_height))
    elif ov_floors and ov_floors >= 1:
        h = min(36.0, float(ov_floors) * 3.3 + 1.2)
    else:
        if btype == "mosque":
            h = 9.5
        elif btype == "hospital":
            h = 12.5
        elif btype == "civic":
            h = 8.5 if area < 400 else 10.5
        elif btype == "market":
            h = 7.2
        elif btype == "shophouse":
            h = 8.2 if area < 220 else 9.8
        elif btype == "small":
            h = 4.2
        else:
            # Thai house: 1-story (4.8-5.8m) or 2-story (6.8-8.2m)
            h = 5.4 if area < 120 else (6.6 if area < 230 else 7.6)

    return btype, round(h, 1), matched_name


# ── Satellite Roof Color Sampler (Real 2026 Google Satellite z18) ───────────
def latlng_to_tile_f(lat, lng, z):
    n = 2 ** z
    x = (lng + 180.0) / 360.0 * n
    lat_r = math.radians(lat)
    y = (1.0 - math.log(math.tan(lat_r) + 1.0 / math.cos(lat_r)) / math.pi) / 2.0 * n
    return x, y


def fetch_sat_tile(z, tx, ty, tile_cache_dir):
    path = os.path.join(tile_cache_dir, f"{z}_{tx}_{ty}.jpg")
    if os.path.exists(path) and os.path.getsize(path) > 500:
        try:
            return (tx, ty), Image.open(path).convert("RGB")
        except Exception:
            pass
    url = f"https://mt1.google.com/vt/lyrs=s&x={tx}&y={ty}&z={z}"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = resp.read()
        with open(path, "wb") as f:
            f.write(data)
        return (tx, ty), Image.open(io.BytesIO(data)).convert("RGB")
    except Exception:
        return (tx, ty), None


def sample_roof_colors(features, z=18):
    tile_cache_dir = os.path.join(CACHE_DIR, "sat_tiles_z18")
    os.makedirs(tile_cache_dir, exist_ok=True)

    needed = set()
    for f in features:
        c = f["properties"]["c"]
        fx, fy = latlng_to_tile_f(c[1], c[0], z)
        needed.add((int(fx), int(fy)))

    print(f"LAB_PROGRESS 48 Downloading {len(needed)} satellite z{z} tiles for true roof colors...", flush=True)
    tiles = {}
    with ThreadPoolExecutor(max_workers=12) as ex:
        futs = [ex.submit(fetch_sat_tile, z, tx, ty, tile_cache_dir) for (tx, ty) in needed]
        for fut in as_completed(futs):
            k, img = fut.result()
            if img is not None:
                tiles[k] = img

    print(f"Loaded {len(tiles)}/{len(needed)} sat tiles. Sampling real roof colors...", flush=True)
    sampled = 0
    for f in features:
        p = f["properties"]
        if p.get("rc"):
            continue
        ring = f["geometry"]["coordinates"][0]
        clng, clat = p["c"]
        # Sample centroid + midpoints towards vertices (5 points inside roof)
        sample_pts = [(clng, clat)]
        step = max(1, (len(ring) - 1) // 4)
        for i in range(0, len(ring) - 1, step):
            vx, vy = ring[i]
            sample_pts.append((clng * 0.55 + vx * 0.45, clat * 0.55 + vy * 0.45))

        rgbs = []
        for lng, lat in sample_pts:
            fx, fy = latlng_to_tile_f(lat, lng, z)
            tx, ty = int(fx), int(fy)
            img = tiles.get((tx, ty))
            if img is None:
                continue
            px = min(255, max(0, int((fx - tx) * 256)))
            py = min(255, max(0, int((fy - ty) * 256)))
            for ox in (-1, 0, 1):
                for oy in (-1, 0, 1):
                    qx = min(255, max(0, px + ox))
                    qy = min(255, max(0, py + oy))
                    r, g, b = img.getpixel((qx, qy))
                    # Filter out deep shadow (<32) and lush green tree overhang
                    if r + g + b < 90:
                        continue
                    if g > r + 14 and g > b + 12 and g < 165:
                        continue
                    rgbs.append((r, g, b))

        if not rgbs:
            continue
        # Median RGB
        rgbs.sort(key=lambda x: x[0] + x[1] + x[2])
        mid = rgbs[len(rgbs) // 2]
        r, g, b = mid[0] / 255.0, mid[1] / 255.0, mid[2] / 255.0
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        # Gentle architectural normalization so roofs look crisp & rich in 3D lighting
        if s > 0.14:
            s = min(0.78, s * 1.28)
        v = max(0.30, min(0.84, v * 1.02))
        rr, gg, bb = colorsys.hsv_to_rgb(h, s, v)
        p["rc"] = "#{:02x}{:02x}{:02x}".format(int(rr * 255), int(gg * 255), int(bb * 255))
        sampled += 1
    print(f"Sampled real roof colors for {sampled}/{len(features)} buildings!", flush=True)


def init_duckdb():
    con = duckdb.connect()
    con.execute("INSTALL httpfs; LOAD httpfs;")
    con.execute("INSTALL spatial; LOAD spatial;")
    con.execute("SET s3_region='us-west-2';")
    con.execute("SET threads=8;")
    return con


def parse_geom_to_ring(geom_json_str):
    g = json.loads(geom_json_str)
    gtype = g.get("type")
    if gtype == "Polygon":
        ring = g["coordinates"][0]
    elif gtype == "MultiPolygon":
        ring = max((p[0] for p in g["coordinates"]), key=len)
    else:
        return None
    if len(ring) < 4:
        return None
    # Simplify overly dense rings & round to 6 decimals
    if len(ring) > 22:
        step = max(1, len(ring) // 16)
        ring = ring[::step]
        if ring[-1] != ring[0]:
            ring.append(ring[0])
    out = [[round(pt[0], 6), round(pt[1], 6)] for pt in ring]
    if out[0] != out[-1]:
        out.append(out[0])
    return out


def build_rueso_core(con, pois):
    print("LAB_PROGRESS 12 Querying Overture 2026-12-16.0 buildings for Rueso (3.6km)...", flush=True)
    # 3.6km box around home
    min_lng, max_lng = HOME_LNG - 0.036, HOME_LNG + 0.036
    min_lat, max_lat = HOME_LAT - 0.034, HOME_LAT + 0.034

    sql = f"""
    SELECT
        id,
        class,
        subtype,
        height,
        num_floors,
        ST_AsGeoJSON(geometry) AS geom_json
    FROM read_parquet('{OVERTURE_S3}', filename=false, hive_partitioning=1)
    WHERE bbox.xmin <= {max_lng} AND bbox.xmax >= {min_lng}
      AND bbox.ymin <= {max_lat} AND bbox.ymax >= {min_lat}
    """
    rows = con.execute(sql).fetchall()
    print(f"Overture raw rows in Rueso bbox: {len(rows)}", flush=True)

    features = []
    centroids = []  # spatial dedupe list (lng, lat)
    idx_num = 1

    # Helper to check duplicate centroid within ~4.5m
    grid_buckets = {}

    def is_dup(clng, clat, tol_m=5.0):
        bx, by = int(clng * 10000), int(clat * 10000)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for olng, olat in grid_buckets.get((bx + dx, by + dy), ()):
                    if haversine_m(clat, clng, olat, olng) < tol_m:
                        return True
        return False

    def register_pt(clng, clat):
        bx, by = int(clng * 10000), int(clat * 10000)
        grid_buckets.setdefault((bx, by), []).append((clng, clat))

    # 1. Explicitly inject user's verified neighborhood buildings first (from 2026 z20 satellite!)
    # Relative to GPS (101.5161127, 6.38614):
    # - Main Red-Roofed House: (-1.0m E, +11.0m N) -> (101.516104, 6.386240), 15.2x9.4m, angle +33 deg
    # - Attached Adjacent House: (+9.0m E, +7.2m N) -> (101.516194, 6.386205), 9.2x8.2m, angle +33 deg
    # - West Neighbor Main Dark-Roof House (missing next to b_1608): (-27.5m E, -9.5m N) -> (101.515864, 6.386054), 19.5x8.5m, angle +54 deg
    custom_home_buildings = [
        {
            "id": "home_main_red",
            "name": "บ้านของมึง (หลังคาแดง)",
            "t": "home",
            "h": 7.4,
            "rc": "#b63a36",
            "clng": 101.516104,
            "clat": 6.386240,
            "ring": make_rect_ring(101.516104, 6.386240, 15.2, 9.4, 33.0),
        },
        {
            "id": "home_attached_east",
            "name": "บ้านติดกัน (ฝั่งตะวันออก)",
            "t": "home",
            "h": 6.6,
            "rc": "#6d3a3a",
            "clng": 101.516194,
            "clat": 6.386205,
            "ring": make_rect_ring(101.516194, 6.386205, 9.2, 8.2, 33.0),
        },
        {
            "id": "neighbor_west_main",
            "name": "",
            "t": "house",
            "h": 6.2,
            "rc": "#474d56",
            "clng": 101.515864,
            "clat": 6.386054,
            "ring": make_rect_ring(101.515864, 6.386054, 19.5, 8.5, 54.0),
        },
    ]

    for ch in custom_home_buildings:
        area, clng, clat = poly_area_and_centroid(ch["ring"])
        d_home = int(round(haversine_m(HOME_LAT, HOME_LNG, clat, clng)))
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [ch["ring"]]},
                "properties": {
                    "id": ch["id"],
                    "n": ch["name"],
                    "t": ch["t"],
                    "h": ch["h"],
                    "a": int(round(area)),
                    "d": d_home,
                    "c": [round(clng, 6), round(clat, 6)],
                    "rc": ch["rc"],
                },
            }
        )
        register_pt(clng, clat)

    # 2. Load existing rueso-3d-buildings.json to preserve stable IDs (like b_148, b_537, b_1778, b_2345, b_2490, b_668)
    existing_path = os.path.join(IN_DIR, "rueso-3d-buildings.json")
    existing_kept = 0
    if os.path.exists(existing_path):
        old_geo = json.load(open(existing_path, encoding="utf-8"))
        for f in old_geo.get("features", []):
            p = f["properties"]
            ring = f["geometry"]["coordinates"][0]
            area, clng, clat = poly_area_and_centroid(ring)
            if is_dup(clng, clat, tol_m=4.5):
                continue
            d_home = int(round(haversine_m(HOME_LAT, HOME_LNG, clat, clng)))
            if d_home > 3500:
                continue
            # Re-classify with improved rural/village classifier!
            btype, h, matched_name = classify_building(area, "", "", None, None, clng, clat, pois)
            # Keep special IDs accurate (b_2490 & b_668 are neighbor annex/house south of user's house)
            if p.get("id") in ("b_2490", "b_668"):
                btype = "small" if area < 55 else "house"
                h = 4.6 if area < 55 else 5.8
                matched_name = ""
            elif p.get("t") == "work":
                btype = "work"
                matched_name = p.get("n") or "ที่ทำงานของมึง"
            elif p.get("n") and not matched_name and "บ้านของมึง" not in p.get("n", ""):
                matched_name = p["n"]

            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Polygon", "coordinates": [ring]},
                    "properties": {
                        "id": p["id"],
                        "n": matched_name,
                        "t": btype,
                        "h": h,
                        "a": int(round(area)),
                        "d": d_home,
                        "c": [round(clng, 6), round(clat, 6)],
                    },
                }
            )
            register_pt(clng, clat)
            existing_kept += 1

    # 3. Merge ALL missing buildings from Overture 2026-12-16.0 (Google Open Buildings + OSM + MS!)
    ov_added = 0
    for oid, oclass, osub, oh, ofloors, gjson in rows:
        ring = parse_geom_to_ring(gjson)
        if not ring:
            continue
        area, clng, clat = poly_area_and_centroid(ring)
        if area < 16.0:
            continue
        d_home = int(round(haversine_m(HOME_LAT, HOME_LNG, clat, clng)))
        if d_home > 3500:
            continue
        if is_dup(clng, clat, tol_m=6.0):
            continue
        btype, h, matched_name = classify_building(area, oclass, osub, oh, ofloors, clng, clat, pois)
        bid = f"ov_{idx_num}"
        idx_num += 1
        features.append(
            {
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [ring]},
                "properties": {
                    "id": bid,
                    "n": matched_name,
                    "t": btype,
                    "h": h,
                    "a": int(round(area)),
                    "d": d_home,
                    "c": [round(clng, 6), round(clat, 6)],
                },
            }
        )
        register_pt(clng, clat)
        ov_added += 1

    print(
        f"Rueso Core merged: {len(features)} total buildings (custom=3, ms_kept={existing_kept}, overture_new={ov_added})",
        flush=True,
    )

    # 4. Sample REAL roof colors from Google Satellite z18!
    sample_roof_colors(features, z=18)

    out_path = os.path.join(OUT_DIR, "rueso-3d-buildings.json")
    geo = {
        "type": "FeatureCollection",
        "meta": {
            "version": 3,
            "source": f"Overture Maps {OVERTURE_RELEASE} + Microsoft ML + Satellite Roof Colors",
            "center": [HOME_LNG, HOME_LAT],
            "radius_m": 3500,
            "count": len(features),
            "overture_added": ov_added,
        },
        "features": features,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(geo, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {out_path} ({os.path.getsize(out_path)/1024:.1f} KB)", flush=True)
    return len(features)


def build_phase4_south_tiles(con):
    """
    Phase 4: Extract Overture 2026-12-16.0 buildings for Southern Thailand major cities
    & main highway corridors (Narathiwat, Yala, Pattani, Sungai Kolok, Hat Yai)
    and slice into compact 0.03-deg (~3.3km) streaming tiles!
    """
    print("LAB_PROGRESS 62 Querying Phase 4 Southern Thailand Overture 2026 buildings...", flush=True)

    # Regional corridor boxes: (name, min_lng, min_lat, max_lng, max_lat)
    zones = [
        # Rueso -> Ra-ngae/Tanyong Mat -> Yi-ngo -> Narathiwat city corridor
        ("Narathiwat-Rueso-Corridor", 101.44, 6.26, 101.88, 6.50),
        # Rueso -> Raman -> Yala city corridor
        ("Yala-Raman-Corridor", 101.20, 6.42, 101.52, 6.62),
        # Pattani city & Highway 42 / 418
        ("Pattani-City-Corridor", 101.14, 6.76, 101.36, 6.94),
        # Bacho / Tak Bai / Sungai Kolok
        ("SungaiKolok-Town", 101.91, 5.99, 102.02, 6.08),
        # Hat Yai / Songkhla city center (major Southern hub!)
        ("HatYai-City", 100.41, 6.95, 100.54, 7.06),
    ]

    tiles_dir = os.path.join(OUT_DIR, "tiles3d")
    os.makedirs(tiles_dir, exist_ok=True)
    TILE_DEG = 0.03

    tile_buckets = {}
    total_phase4 = 0

    for idx_z, (zname, x0, y0, x1, y1) in enumerate(zones):
        pct = 64 + idx_z * 6
        print(f"LAB_PROGRESS {pct} Extracting {zname}...", flush=True)
        sql = f"""
        SELECT
            class,
            subtype,
            height,
            num_floors,
            ST_AsGeoJSON(geometry) AS geom_json
        FROM read_parquet('{OVERTURE_S3}', filename=false, hive_partitioning=1)
        WHERE bbox.xmin <= {x1} AND bbox.xmax >= {x0}
          AND bbox.ymin <= {y1} AND bbox.ymax >= {y0}
        """
        rows = con.execute(sql).fetchall()
        print(f"  {zname}: {len(rows)} raw buildings", flush=True)
        for oclass, osub, oh, ofloors, gjson in rows:
            ring = parse_geom_to_ring(gjson)
            if not ring:
                continue
            area, clng, clat = poly_area_and_centroid(ring)
            if area < 24.0:
                continue
            # Skip inside Rueso 3.4km core (already served by high-detail rueso-3d-buildings.json!)
            if haversine_m(HOME_LAT, HOME_LNG, clat, clng) < 3350:
                continue

            c_low = (oclass or "").lower()
            s_low = (osub or "").lower()
            if "mosque" in c_low or "religious" in s_low:
                btype = "mosque"
            elif "hospital" in c_low or s_low == "medical":
                btype = "hospital"
            elif s_low in ("education", "civic", "transportation"):
                btype = "civic"
            elif s_low == "commercial" or "retail" in c_low or (120 <= area <= 380 and (int(abs(clng * 1e4)) % 2 == 0) and zname in ("HatYai-City", "Pattani-City-Corridor")):
                btype = "shophouse"
            elif area > 550:
                btype = "civic"
            elif area < 50:
                btype = "small"
            else:
                btype = "house"

            if oh and oh >= 3.0:
                h = round(min(45.0, float(oh)), 1)
            elif ofloors and ofloors >= 1:
                h = round(min(42.0, float(ofloors) * 3.3 + 1.0), 1)
            else:
                h = 10.0 if btype == "mosque" else (11.5 if btype == "civic" else (8.6 if btype == "shophouse" else (4.4 if btype == "small" else (5.6 if area < 130 else 7.2))))

            ix = int(math.floor(clng / TILE_DEG))
            iy = int(math.floor(clat / TILE_DEG))
            # Ultra-compact tuple format per tile: [ring_5dec, h, btype_code, clng_5, clat_5]
            # btype_code: h=house, s=shophouse, c=civic, m=mosque, p=hospital, k=small
            tcode = {"house": "h", "shophouse": "s", "civic": "c", "mosque": "m", "hospital": "p", "small": "k"}.get(btype, "h")
            r5 = [[round(pt[0], 5), round(pt[1], 5)] for pt in ring]
            tile_buckets.setdefault((ix, iy), []).append([r5, h, tcode, round(clng, 5), round(clat, 5)])
            total_phase4 += 1

    print(f"LAB_PROGRESS 94 Writing {len(tile_buckets)} Phase 4 spatial tiles ({total_phase4} buildings)...", flush=True)
    index_tiles = {}
    for (ix, iy), blds in tile_buckets.items():
        # Cap super-dense urban tiles to largest 1,400 buildings so mobile stays 60fps
        if len(blds) > 1400:
            blds.sort(key=lambda b: len(b[0]) * 10 + b[1], reverse=True)
            blds = blds[:1400]
        key = f"{ix}_{iy}"
        tpath = os.path.join(tiles_dir, f"t_{key}.json")
        with open(tpath, "w", encoding="utf-8") as f:
            json.dump({"k": key, "b": blds}, f, separators=(",", ":"))
        index_tiles[key] = len(blds)

    index_obj = {
        "version": 1,
        "release": OVERTURE_RELEASE,
        "tileDeg": TILE_DEG,
        "totalBuildings": sum(index_tiles.values()),
        "tileCount": len(index_tiles),
        "zones": [z[0] for z in zones],
        "tiles": index_tiles,
    }
    with open(os.path.join(tiles_dir, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index_obj, f, ensure_ascii=False, separators=(",", ":"))

    print(
        f"LAB_PROGRESS 100 Phase 4 complete: {index_obj['totalBuildings']} regional buildings across {len(index_tiles)} tiles!",
        flush=True,
    )


def main():
    pois_path = os.path.join(IN_DIR, "rueso-3d-pois.json")
    pois = []
    if os.path.exists(pois_path):
        pois = json.load(open(pois_path, encoding="utf-8")).get("pois", [])

    con = init_duckdb()
    rueso_count = build_rueso_core(con, pois)
    build_phase4_south_tiles(con)
    print(f"ALL DONE! Rueso={rueso_count}", flush=True)


if __name__ == "__main__":
    main()
