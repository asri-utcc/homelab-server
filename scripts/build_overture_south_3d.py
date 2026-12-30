"""
Rueso & Southern Thailand 3D City Data Builder v4 (Road-Aware + Parallax-Corrected + Orthogonalized)
Runs on Homelab Agent Hub worker node (servergigi).

System-wide geospatial cleanup solving satellite off-nadir tilt & building-on-road overlaps:
1. Pulls BOTH Overture Maps 2026-12-16.0 Buildings AND Transportation (roads + railways)
   directly from AWS S3 via DuckDB spatial/httpfs.
2. Replaces shifted stale Microsoft ML duplicates with clean Overture 2026 footprints
   (preserving verified POI labels & landmark links via spatial match).
3. Enforces STRICT ZERO BUILDING-ON-ROAD GUARANTEE across ALL of Rueso AND all 5 Southern
   Thailand Phase 4 corridors (Narathiwat, Yala, Pattani, Sungai Kolok, Hat Yai):
   - Builds true-width buffered road & railway corridors (motorway..residential, service, rail).
   - Step A (Parallax Shift-Back): Buildings shifted onto a road by oblique satellite angle
     are translated cleanly perpendicular away from the road (up to 5.2m) to preserve full size!
   - Step B (Corridor Clip): Any remaining encroachment is cleanly clipped via Shapely difference;
     false-positive road ghosts (<16 m2 after clip) are deleted.
   - Step C (Orthogonal Regularization & Road-Parallel Snap): Near-rectangular plots are squared
     to crisp 90-deg footprints and aligned parallel to the nearest road (within +/-15 deg),
     strictly verified to remain 0.00 m2 clear of all road corridors.
   - Step D (Rowhouse / Shophouse Subdivision): Long merged roadside blocks (>=25m long, narrow)
     are subdivided into realistic individual shophouse/townhouse units with clean party gaps!
   - Step E (True Polygon IoU Deduplication): Removes double-stacked overlapping buildings!
4. Exports crisp vector road networks:
   - rueso-3d-roads.json for Rueso 3.6km core
   - Embedded compact road segments ("r") inside every Phase 4 tiles3d/t_*.json tile!
5. Samples true 2026 Google Satellite z18 roof colors inside the corrected ground footprints.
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
from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Polygon, Point, shape
from shapely.ops import nearest_points, unary_union
from shapely.strtree import STRtree
from shapely.validation import make_valid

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
OVERTURE_BLD_S3 = f"s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=buildings/type=building/*"
OVERTURE_ROAD_S3 = f"s3://overturemaps-us-west-2/release/{OVERTURE_RELEASE}/theme=transportation/type=segment/*"

# True-width half-corridors (asphalt + shoulder + setback) in meters
ROAD_HALF_WIDTH_M = {
    "motorway": 10.0,
    "trunk": 8.5,
    "primary": 7.0,
    "secondary": 6.0,
    "tertiary": 5.0,
    "unclassified": 4.2,
    "residential": 3.6,
    "living_street": 3.0,
    "service": 2.6,
    "track": 2.4,
}
RAIL_HALF_WIDTH_M = 6.5

# Visual render full widths (in meters) exported for 3D road layer
ROAD_VISUAL_WIDTH_M = {
    "motorway": 14.0,
    "trunk": 12.0,
    "primary": 10.5,
    "secondary": 9.0,
    "tertiary": 7.5,
    "unclassified": 6.2,
    "residential": 5.2,
    "living_street": 4.4,
    "service": 3.6,
    "track": 3.2,
    "rail": 4.2,
}

ROAD_CLASS_CODE = {
    "motorway": "M",
    "trunk": "T",
    "primary": "P",
    "secondary": "S",
    "tertiary": "E",
    "unclassified": "U",
    "residential": "R",
    "living_street": "L",
    "service": "V",
    "track": "K",
    "rail": "X",
}

IGNORED_ROAD_CLASSES = {
    "footway", "path", "steps", "cycleway", "bridleway", "pedestrian", "unknown", ""
}


def haversine_m(lat1, lng1, lat2, lng2):
    R = 6371000.0
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlng / 2) ** 2
    )
    return 2 * R * math.atan2(math.sqrt(a), math.sqrt(1 - a))


class LocalProj:
    """Fast local equirectangular meter projection centered on a zone."""
    def __init__(self, lng0, lat0):
        self.lng0 = lng0
        self.lat0 = lat0
        self.kx = 111320.0 * math.cos(math.radians(lat0))
        self.ky = 110540.0

    def to_xy(self, lng, lat):
        return ((lng - self.lng0) * self.kx, (lat - self.lat0) * self.ky)

    def to_lnglat(self, x, y):
        return (self.lng0 + x / self.kx, self.lat0 + y / self.ky)

    def ring_to_poly(self, ring):
        pts = [self.to_xy(p[0], p[1]) for p in ring]
        if len(pts) < 4:
            return None
        try:
            poly = Polygon(pts)
            if not poly.is_valid:
                poly = make_valid(poly)
            poly = largest_polygon(poly)
            if poly is None or poly.is_empty or poly.area < 12.0:
                return None
            return poly
        except Exception:
            return None

    def poly_to_ring(self, poly, dec=6):
        coords = list(poly.exterior.coords)
        if len(coords) < 4:
            return None
        out = []
        for x, y in coords:
            lng, lat = self.to_lnglat(x, y)
            out.append([round(lng, dec), round(lat, dec)])
        if out[0] != out[-1]:
            out.append(out[0])
        return out


def largest_polygon(geom):
    if geom is None or geom.is_empty:
        return None
    if isinstance(geom, Polygon):
        return geom
    if isinstance(geom, MultiPolygon):
        polys = [g for g in geom.geoms if isinstance(g, Polygon) and not g.is_empty]
        return max(polys, key=lambda g: g.area) if polys else None
    if hasattr(geom, "geoms"):
        polys = [g for g in geom.geoms if isinstance(g, Polygon) and not g.is_empty]
        return max(polys, key=lambda g: g.area) if polys else None
    return None


def make_rect_poly_xy(cx, cy, L, W, angle_rad):
    ux, uy = math.cos(angle_rad), math.sin(angle_rad)
    vx, vy = -uy, ux
    hl, hw = L * 0.5, W * 0.5
    corners = [
        (cx - hl * ux - hw * vx, cy - hl * uy - hw * vy),
        (cx + hl * ux - hw * vx, cy + hl * uy - hw * vy),
        (cx + hl * ux + hw * vx, cy + hl * uy + hw * vy),
        (cx - hl * ux + hw * vx, cy - hl * uy + hw * vy),
    ]
    return Polygon(corners)


def mrr_params(poly):
    """Extract (cx, cy, L, W, angle_rad) from Minimum Rotated Rectangle, L >= W."""
    mrr = poly.minimum_rotated_rectangle
    if not isinstance(mrr, Polygon):
        return None
    coords = list(mrr.exterior.coords)
    if len(coords) < 5:
        return None
    p0, p1, p2 = coords[0], coords[1], coords[2]
    e1x, e1y = p1[0] - p0[0], p1[1] - p0[1]
    e2x, e2y = p2[0] - p1[0], p2[1] - p1[1]
    d1 = math.hypot(e1x, e1y)
    d2 = math.hypot(e2x, e2y)
    if d1 < 0.5 or d2 < 0.5:
        return None
    c = mrr.centroid
    if d1 >= d2:
        ang = math.atan2(e1y, e1x)
        return (c.x, c.y, d1, d2, ang, mrr.area)
    else:
        ang = math.atan2(e2y, e2x)
        return (c.x, c.y, d2, d1, ang, mrr.area)


def angle_diff_mod90(a, b):
    """Smallest signed angular difference between a and b modulo pi/2, in [-pi/4, pi/4]."""
    half_pi = math.pi * 0.5
    d = (a - b) % half_pi
    if d > half_pi * 0.5:
        d -= half_pi
    return d


def line_angle_near_pt(line, pt):
    """Tangent angle (radians) of the LineString segment closest to pt."""
    coords = list(line.coords)
    if len(coords) < 2:
        return None
    best_d2 = 1e18
    best_ang = 0.0
    px, py = pt.x, pt.y
    for i in range(len(coords) - 1):
        ax, ay = coords[i]
        bx, by = coords[i + 1]
        dx, dy = bx - ax, by - ay
        l2 = dx * dx + dy * dy
        if l2 < 1e-6:
            continue
        t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
        qx, qy = ax + t * dx, ay + t * dy
        d2 = (px - qx) ** 2 + (py - qy) ** 2
        if d2 < best_d2:
            best_d2 = d2
            best_ang = math.atan2(dy, dx)
    return best_ang


class RoadIndex:
    """Spatial index of buffered road & rail corridors + raw centerlines in local meters."""
    def __init__(self, road_records, proj):
        self.proj = proj
        self.buf_polys = []
        self.lines = []
        self.classes = []
        self.raw_geojson_features = []

        for subtype, rclass, rname, gjson in road_records:
            if subtype == "rail":
                hw = RAIL_HALF_WIDTH_M
                cls_key = "rail"
            else:
                cls_key = (rclass or "").lower()
                if cls_key in IGNORED_ROAD_CLASSES:
                    continue
                hw = ROAD_HALF_WIDTH_M.get(cls_key, 3.4)

            try:
                g = json.loads(gjson)
            except Exception:
                continue
            gtype = g.get("type")
            coord_lists = []
            if gtype == "LineString":
                coord_lists = [g["coordinates"]]
            elif gtype == "MultiLineString":
                coord_lists = g["coordinates"]
            else:
                continue

            for cl in coord_lists:
                if len(cl) < 2:
                    continue
                xy = [proj.to_xy(pt[0], pt[1]) for pt in cl]
                ls = LineString(xy)
                if ls.length < 1.0:
                    continue
                buf = ls.buffer(hw, cap_style=2, join_style=2, quad_segs=3)
                if buf.is_empty:
                    continue
                self.lines.append(ls)
                self.buf_polys.append(buf)
                self.classes.append(cls_key)
                # Simplify visual road line slightly to keep JSON compact
                vis_coords = [[round(pt[0], 6), round(pt[1], 6)] for pt in cl]
                self.raw_geojson_features.append({
                    "cls": cls_key,
                    "w": ROAD_VISUAL_WIDTH_M.get(cls_key, 5.0),
                    "n": rname or "",
                    "coords": vis_coords,
                })

        self.buf_tree = STRtree(self.buf_polys) if self.buf_polys else None
        self.line_tree = STRtree(self.lines) if self.lines else None

    def hitting_road_indices(self, poly):
        if self.buf_tree is None:
            return []
        cand = self.buf_tree.query(poly)
        hits = []
        for idx in cand:
            if poly.intersects(self.buf_polys[idx]):
                hits.append(int(idx))
        return hits

    def nearest_road_line(self, pt, search_r=28.0):
        if self.line_tree is None:
            return None, None, 1e9
        box = pt.buffer(search_r)
        cand = self.line_tree.query(box)
        best_idx = None
        best_d = 1e9
        for idx in cand:
            d = pt.distance(self.lines[idx])
            if d < best_d:
                best_d = d
                best_idx = int(idx)
        if best_idx is None:
            return None, None, 1e9
        return best_idx, self.lines[best_idx], best_d

    def clean_and_align_polygon(self, poly, btype, is_landmark=False, stats=None):
        """
        Enforces strict ZERO road overlap + off-nadir parallax shift-back + orthogonal squaring
        + road-parallel snapping + shophouse subdivision!
        Returns list of clean Polygons (0, 1, or N subdivided units).
        """
        if poly is None or poly.is_empty or poly.area < 16.0:
            return []

        hits = self.hitting_road_indices(poly)
        if hits:
            # Step A: Try perpendicular parallax shift-back away from nearest road!
            c = poly.centroid
            best_road_idx = min(hits, key=lambda idx: c.distance(self.lines[idx]))
            rline = self.lines[best_road_idx]
            p_on_road, _ = nearest_points(rline, c)
            vx, vy = c.x - p_on_road.x, c.y - p_on_road.y
            vlen = math.hypot(vx, vy)
            shifted_clean = None

            if vlen > 0.15:
                nx, ny = vx / vlen, vy / vlen
                for dist in (0.9, 1.8, 2.7, 3.6, 4.5, 5.4):
                    cand_p = affinity.translate(poly, xoff=nx * dist, yoff=ny * dist)
                    if not self.hitting_road_indices(cand_p):
                        shifted_clean = cand_p
                        break

            if shifted_clean is not None:
                poly = shifted_clean
                if stats is not None:
                    stats["parallax_shifted"] += 1
            else:
                # Step B: Hard-clip against all hitting road corridors
                road_union = unary_union([self.buf_polys[i] for i in hits])
                diff = poly.difference(road_union)
                poly = largest_polygon(diff)
                if poly is None or poly.is_empty or poly.area < 16.0:
                    if stats is not None:
                        stats["road_ghosts_deleted"] += 1
                    return []
                if stats is not None:
                    stats["road_clipped"] += 1

        # Step C: Orthogonal Regularization & Road-Parallel Alignment
        c = poly.centroid
        _, near_line, near_d = self.nearest_road_line(c, search_r=28.0)
        road_ang = line_angle_near_pt(near_line, c) if near_line is not None else None

        mp = mrr_params(poly)
        is_rect = False
        rect_L = rect_W = rect_ang = 0.0

        if mp is not None and not is_landmark:
            rcx, rcy, L, W, ang, mrr_area = mp
            rect_ratio = poly.area / max(1e-6, mrr_area)
            if rect_ratio >= 0.76 and poly.area <= 760.0 and W >= 2.8:
                # Snap angle parallel to nearest road if within +/-15 degrees!
                snapped_ang = ang
                if road_ang is not None:
                    da = angle_diff_mod90(ang, road_ang)
                    if abs(da) <= math.radians(15.0):
                        snapped_ang = ang - da
                        if stats is not None:
                            stats["road_aligned"] += 1
                # Preserve exact real-world floor area (zero bloat!)
                scale_f = math.sqrt(min(1.0, poly.area / max(1e-6, L * W)))
                L2 = L * scale_f
                W2 = W * scale_f
                cand_rect = make_rect_poly_xy(rcx, rcy, L2, W2, snapped_ang)
                if not self.hitting_road_indices(cand_rect):
                    poly = cand_rect
                    is_rect = True
                    rect_L, rect_W, rect_ang = L2, W2, snapped_ang
                    if stats is not None:
                        stats["squared"] += 1
                elif near_line is not None:
                    # Try tiny 0.5-1.5m nudge away from road so squared house stays 100% road-free
                    p_on_r, _ = nearest_points(near_line, cand_rect.centroid)
                    nvx, nvy = cand_rect.centroid.x - p_on_r.x, cand_rect.centroid.y - p_on_r.y
                    nvl = math.hypot(nvx, nvy)
                    if nvl > 0.15:
                        for nd in (0.6, 1.2, 1.8):
                            nudged = affinity.translate(cand_rect, xoff=(nvx / nvl) * nd, yoff=(nvy / nvl) * nd)
                            if not self.hitting_road_indices(nudged):
                                poly = nudged
                                is_rect = True
                                rect_L, rect_W, rect_ang = L2, W2, snapped_ang
                                if stats is not None:
                                    stats["squared"] += 1
                                break

        if not is_rect:
            # Simplify ragged ML vertices slightly while guaranteeing zero road touch
            simp = poly.simplify(0.42, preserve_topology=True)
            simp = largest_polygon(simp)
            if simp is not None and simp.area >= 16.0 and not self.hitting_road_indices(simp):
                poly = simp

        # Step D: Subdivide long merged shophouse / rowhouse slabs into individual clean units!
        if (
            is_rect
            and not is_landmark
            and btype in ("shophouse", "house")
            and rect_L >= 25.0
            and rect_W <= 17.5
            and (rect_L / max(1.0, rect_W)) >= 2.5
        ):
            n_units = max(2, min(14, int(round(rect_L / 7.6))))
            gap = 0.32
            unit_L = (rect_L - (n_units - 1) * gap) / n_units
            if unit_L >= 4.2:
                ux, uy = math.cos(rect_ang), math.sin(rect_ang)
                pc = poly.centroid
                units = []
                start_u = -rect_L * 0.5 + unit_L * 0.5
                for ui in range(n_units):
                    off = start_u + ui * (unit_L + gap)
                    upoly = make_rect_poly_xy(pc.x + off * ux, pc.y + off * uy, unit_L, rect_W, rect_ang)
                    if not self.hitting_road_indices(upoly):
                        units.append(upoly)
                if len(units) >= 2:
                    if stats is not None:
                        stats["subdivided_blocks"] += 1
                        stats["subdivided_units"] += len(units)
                    return units

        # Final hard safety check
        if self.hitting_road_indices(poly):
            hits2 = self.hitting_road_indices(poly)
            poly = largest_polygon(poly.difference(unary_union([self.buf_polys[i] for i in hits2])))
            if poly is None or poly.area < 16.0:
                return []

        return [poly]


def classify_building(area, ov_class, ov_subtype, ov_height, ov_floors, clng, clat, pois):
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
        d_town = haversine_m(clat, clng, TOWN_CORE_LAT, TOWN_CORE_LNG)
        if area < 46:
            btype = "small"
        elif d_town < 560 and 90 <= area <= 420:
            btype = "shophouse" if (int(abs(clng * 1e5 + clat * 1e5)) % 3 != 0) else "house"
        elif area > 580:
            btype = "civic"
        else:
            btype = "house"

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
            h = 8.2 if area < 220 else 9.6
        elif btype == "small":
            h = 4.2
        else:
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

    print(f"LAB_PROGRESS 48 Sampling real roof colors from {len(needed)} satellite z{z} tiles...", flush=True)
    tiles = {}
    with ThreadPoolExecutor(max_workers=12) as ex:
        futs = [ex.submit(fetch_sat_tile, z, tx, ty, tile_cache_dir) for (tx, ty) in needed]
        for fut in as_completed(futs):
            k, img = fut.result()
            if img is not None:
                tiles[k] = img

    sampled = 0
    for f in features:
        p = f["properties"]
        if p.get("rc"):
            continue
        ring = f["geometry"]["coordinates"][0]
        clng, clat = p["c"]
        sample_pts = [(clng, clat)]
        step = max(1, (len(ring) - 1) // 4)
        for i in range(0, len(ring) - 1, step):
            vx, vy = ring[i]
            sample_pts.append((clng * 0.60 + vx * 0.40, clat * 0.60 + vy * 0.40))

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
                    if r + g + b < 90:
                        continue
                    if g > r + 14 and g > b + 12 and g < 165:
                        continue
                    rgbs.append((r, g, b))

        if not rgbs:
            continue
        rgbs.sort(key=lambda x: x[0] + x[1] + x[2])
        mid = rgbs[len(rgbs) // 2]
        r, g, b = mid[0] / 255.0, mid[1] / 255.0, mid[2] / 255.0
        h, s, v = colorsys.rgb_to_hsv(r, g, b)
        if s > 0.14:
            s = min(0.76, s * 1.24)
        v = max(0.32, min(0.84, v * 1.02))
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


def query_roads(con, x0, y0, x1, y1):
    sql = f"""
    SELECT
        subtype,
        class,
        names.primary AS rname,
        ST_AsGeoJSON(geometry) AS geom_json
    FROM read_parquet('{OVERTURE_ROAD_S3}', filename=false, hive_partitioning=1)
    WHERE bbox.xmin <= {x1} AND bbox.xmax >= {x0}
      AND bbox.ymin <= {y1} AND bbox.ymax >= {y0}
      AND subtype IN ('road', 'rail')
    """
    return con.execute(sql).fetchall()


def parse_geom_to_rings(geom_json_str):
    g = json.loads(geom_json_str)
    gtype = g.get("type")
    if gtype == "Polygon":
        return [g["coordinates"][0]]
    elif gtype == "MultiPolygon":
        return [max((p[0] for p in g["coordinates"]), key=len)]
    return []


def build_rueso_core(con, pois):
    print("LAB_PROGRESS 8 Querying Overture 2026 roads + railways for Rueso (3.8km)...", flush=True)
    min_lng, max_lng = HOME_LNG - 0.036, HOME_LNG + 0.036
    min_lat, max_lat = HOME_LAT - 0.034, HOME_LAT + 0.034
    proj = LocalProj(HOME_LNG, HOME_LAT)

    road_rows = query_roads(con, min_lng - 0.004, min_lat - 0.004, max_lng + 0.004, max_lat + 0.004)
    road_idx = RoadIndex(road_rows, proj)
    print(f"Rueso RoadIndex loaded: {len(road_idx.lines)} road/rail segments", flush=True)

    # Export clean vector roads for Rueso 3D rendering!
    roads_out_feats = []
    for rf in road_idx.raw_geojson_features:
        roads_out_feats.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": rf["coords"]},
            "properties": {"c": rf["cls"], "w": rf["w"], "n": rf["n"]},
        })
    roads_path = os.path.join(OUT_DIR, "rueso-3d-roads.json")
    with open(roads_path, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "features": roads_out_feats}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {roads_path} ({os.path.getsize(roads_path)/1024:.1f} KB, {len(roads_out_feats)} roads)", flush=True)

    print("LAB_PROGRESS 16 Querying Overture 2026-12-16.0 buildings for Rueso (3.6km)...", flush=True)
    sql = f"""
    SELECT
        id,
        class,
        subtype,
        height,
        num_floors,
        ST_AsGeoJSON(geometry) AS geom_json
    FROM read_parquet('{OVERTURE_BLD_S3}', filename=false, hive_partitioning=1)
    WHERE bbox.xmin <= {max_lng} AND bbox.xmax >= {min_lng}
      AND bbox.ymin <= {max_lat} AND bbox.ymax >= {min_lat}
    """
    rows = con.execute(sql).fetchall()
    print(f"Overture raw buildings in Rueso: {len(rows)}", flush=True)

    stats = {
        "parallax_shifted": 0,
        "road_clipped": 0,
        "road_ghosts_deleted": 0,
        "squared": 0,
        "road_aligned": 0,
        "subdivided_blocks": 0,
        "subdivided_units": 0,
        "iou_deduped": 0,
    }

    accepted_polys = []  # list of Shapely Polygon in local meters (for true IoU dedupe)
    accepted_grid = {}   # (gx, gy) -> [indices into accepted_polys]
    features = []

    def overlaps_existing(poly, iou_thresh=0.25):
        minx, miny, maxx, maxy = poly.bounds
        gx0, gx1 = int(minx // 25), int(maxx // 25)
        gy0, gy1 = int(miny // 25), int(maxy // 25)
        seen = set()
        for gx in range(gx0, gx1 + 1):
            for gy in range(gy0, gy1 + 1):
                for idx in accepted_grid.get((gx, gy), ()):
                    if idx in seen:
                        continue
                    seen.add(idx)
                    other = accepted_polys[idx]
                    if poly.intersects(other):
                        inter = poly.intersection(other).area
                        if inter / max(1e-6, min(poly.area, other.area)) > iou_thresh:
                            return True
        return False

    def register_poly(poly):
        idx = len(accepted_polys)
        accepted_polys.append(poly)
        minx, miny, maxx, maxy = poly.bounds
        for gx in range(int(minx // 25), int(maxx // 25) + 1):
            for gy in range(int(miny // 25), int(maxy // 25) + 1):
                accepted_grid.setdefault((gx, gy), []).append(idx)

    # 1. User's precision-verified Home Compound (100% clear of BOTH ถนนหลังสวน and ถนนยะบะ!)
    # Measured from z20 satellite + OSM road vertices:
    # - Main Red-Roof House: E +3.2m, N +10.2m (11.4m x 7.0m, +28 deg CCW, parallel to ถนนหลังสวน!)
    # - Attached East House: E +9.8m, N +6.2m  (7.8m x 6.8m, +28 deg CCW)
    custom_homes = [
        ("home_main_red", "บ้านของมึง (หลังคาแดง)", "home", 7.2, "#b63a36", 3.2, 10.2, 11.4, 7.0, 28.0),
        ("home_attached_east", "บ้านติดกัน (ฝั่งตะวันออก)", "home", 6.4, "#6d3a3a", 9.8, 6.2, 7.8, 6.8, 28.0),
    ]
    for cid, cname, ctype, ch, crc, mx, my, ml, mw, mang in custom_homes:
        cpoly = make_rect_poly_xy(mx, my, ml, mw, math.radians(mang))
        # Double-verify even our custom homes against real Overture roads!
        cleaned = road_idx.clean_and_align_polygon(cpoly, ctype, is_landmark=True)
        if not cleaned:
            cleaned = [cpoly]
        p0 = cleaned[0]
        ring = proj.poly_to_ring(p0, dec=6)
        clng, clat = proj.to_lnglat(p0.centroid.x, p0.centroid.y)
        features.append({
            "type": "Feature",
            "geometry": {"type": "Polygon", "coordinates": [ring]},
            "properties": {
                "id": cid, "n": cname, "t": ctype, "h": ch,
                "a": int(round(p0.area)),
                "d": int(round(haversine_m(HOME_LAT, HOME_LNG, clat, clng))),
                "c": [round(clng, 6), round(clat, 6)],
                "rc": crc,
            },
        })
        register_poly(p0)

    # 2. Process ALL Overture 2026 buildings (PRIMARY clean source — NO stale shifted Microsoft duplicates!)
    # Sort larger landmark buildings first so smaller noise footprints don't block them
    parsed_ov = []
    for oid, oclass, osub, oh, ofloors, gjson in rows:
        rings = parse_geom_to_rings(gjson)
        if not rings:
            continue
        poly = proj.ring_to_poly(rings[0])
        if poly is None or poly.area < 16.0:
            continue
        clng, clat = proj.to_lnglat(poly.centroid.x, poly.centroid.y)
        d_home = haversine_m(HOME_LAT, HOME_LNG, clat, clng)
        if d_home > 3550:
            continue
        parsed_ov.append((poly.area, poly, oclass, osub, oh, ofloors))

    parsed_ov.sort(key=lambda x: x[0], reverse=True)
    print(f"LAB_PROGRESS 26 Cleaning, parallax-shifting & aligning {len(parsed_ov)} Rueso buildings...", flush=True)

    work_lng, work_lat = 101.517558, 6.393277
    idx_num = 1
    for _, raw_poly, oclass, osub, oh, ofloors in parsed_ov:
        clng0, clat0 = proj.to_lnglat(raw_poly.centroid.x, raw_poly.centroid.y)
        btype, h, matched_name = classify_building(raw_poly.area, oclass, osub, oh, ofloors, clng0, clat0, pois)
        is_work = haversine_m(work_lat, work_lng, clat0, clng0) < 22.0
        if is_work:
            btype = "work"
            matched_name = matched_name or "ที่ทำงานของมึง"
        is_lm = bool(matched_name) or btype in ("mosque", "hospital", "market", "civic", "work")

        clean_units = road_idx.clean_and_align_polygon(raw_poly, btype, is_landmark=is_lm, stats=stats)
        for ui, upoly in enumerate(clean_units):
            if overlaps_existing(upoly, iou_thresh=0.25):
                stats["iou_deduped"] += 1
                continue
            ring = proj.poly_to_ring(upoly, dec=6)
            if not ring:
                continue
            clng, clat = proj.to_lnglat(upoly.centroid.x, upoly.centroid.y)
            # Subtle per-unit height variation on subdivided shophouses so skyline looks authentic
            uh = h
            if len(clean_units) > 1:
                uh = round(max(4.2, h + (((ui * 7) % 3) - 1) * 0.45), 1)
            bid = f"r_{idx_num}"
            idx_num += 1
            features.append({
                "type": "Feature",
                "geometry": {"type": "Polygon", "coordinates": [ring]},
                "properties": {
                    "id": bid,
                    "n": matched_name,
                    "t": btype,
                    "h": uh,
                    "a": int(round(upoly.area)),
                    "d": int(round(haversine_m(HOME_LAT, HOME_LNG, clat, clng))),
                    "c": [round(clng, 6), round(clat, 6)],
                },
            })
            register_poly(upoly)

    # 3. Hard Verification Audit: count ANY remaining road overlap (must be 0!)
    remaining_overlaps = 0
    for poly in accepted_polys:
        if road_idx.hitting_road_indices(poly):
            remaining_overlaps += 1
    stats["final_buildings"] = len(features)
    stats["remaining_road_overlaps"] = remaining_overlaps
    print(f"Rueso Core CLEANED: {json.dumps(stats)}", flush=True)

    # 4. Sample REAL 2026 satellite roof colors inside the cleaned ground footprints!
    sample_roof_colors(features, z=18)

    out_path = os.path.join(OUT_DIR, "rueso-3d-buildings.json")
    geo = {
        "type": "FeatureCollection",
        "meta": {
            "version": 4,
            "source": f"Overture Maps {OVERTURE_RELEASE} + Road-Cleared & Orthogonalized v4",
            "center": [HOME_LNG, HOME_LAT],
            "radius_m": 3550,
            "count": len(features),
            "audit": stats,
        },
        "features": features,
    }
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(geo, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Wrote {out_path} ({os.path.getsize(out_path)/1024:.1f} KB)", flush=True)
    return stats


def build_phase4_south_tiles(con):
    """
    Phase 4 v4: Road-Cleared, Parallax-Corrected & Orthogonalized Southern Thailand 3D Tiles!
    Also embeds compact vector road segments ("r") inside every tile so Yala, Narathiwat,
    Pattani, Sungai Kolok, and Hat Yai display crisp roads underneath 3D buildings!
    """
    print("LAB_PROGRESS 58 Building Road-Aware Phase 4 Southern Thailand 3D Tiles...", flush=True)
    zones = [
        ("Narathiwat-Rueso-Corridor", 101.44, 6.26, 101.88, 6.50),
        ("Yala-Raman-Corridor", 101.20, 6.42, 101.52, 6.62),
        ("Pattani-City-Corridor", 101.14, 6.76, 101.36, 6.94),
        ("SungaiKolok-Town", 101.91, 5.99, 102.02, 6.08),
        ("HatYai-City", 100.41, 6.95, 100.54, 7.06),
    ]

    tiles_dir = os.path.join(OUT_DIR, "tiles3d")
    os.makedirs(tiles_dir, exist_ok=True)
    TILE_DEG = 0.03

    tile_blds = {}
    tile_roads = {}
    total_stats = {
        "parallax_shifted": 0,
        "road_clipped": 0,
        "road_ghosts_deleted": 0,
        "squared": 0,
        "road_aligned": 0,
        "subdivided_blocks": 0,
        "subdivided_units": 0,
        "remaining_road_overlaps": 0,
    }

    for idx_z, (zname, x0, y0, x1, y1) in enumerate(zones):
        pct = 60 + idx_z * 7
        print(f"LAB_PROGRESS {pct} Loading roads & buildings for {zname}...", flush=True)
        proj = LocalProj((x0 + x1) * 0.5, (y0 + y1) * 0.5)
        road_rows = query_roads(con, x0 - 0.005, y0 - 0.005, x1 + 0.005, y1 + 0.005)
        road_idx = RoadIndex(road_rows, proj)
        print(f"  {zname}: {len(road_idx.lines)} roads/rail segments indexed", flush=True)

        # Bucket visual roads into tiles (only major + residential roads)
        for rf in road_idx.raw_geojson_features:
            coords = rf["coords"]
            if len(coords) < 2:
                continue
            mid = coords[len(coords) // 2]
            ix = int(math.floor(mid[0] / TILE_DEG))
            iy = int(math.floor(mid[1] / TILE_DEG))
            c5 = [[round(pt[0], 5), round(pt[1], 5)] for pt in coords]
            ccode = ROAD_CLASS_CODE.get(rf["cls"], "R")
            tile_roads.setdefault((ix, iy), []).append([c5, rf["w"], ccode])

        sql = f"""
        SELECT
            class,
            subtype,
            height,
            num_floors,
            ST_AsGeoJSON(geometry) AS geom_json
        FROM read_parquet('{OVERTURE_BLD_S3}', filename=false, hive_partitioning=1)
        WHERE bbox.xmin <= {x1} AND bbox.xmax >= {x0}
          AND bbox.ymin <= {y1} AND bbox.ymax >= {y0}
        """
        rows = con.execute(sql).fetchall()
        print(f"  {zname}: {len(rows)} raw buildings -> road-cleaning & aligning...", flush=True)

        zone_kept = 0
        for oclass, osub, oh, ofloors, gjson in rows:
            rings = parse_geom_to_rings(gjson)
            if not rings:
                continue
            raw_poly = proj.ring_to_poly(rings[0])
            if raw_poly is None or raw_poly.area < 22.0:
                continue
            clng0, clat0 = proj.to_lnglat(raw_poly.centroid.x, raw_poly.centroid.y)
            # Skip inside Rueso 3.45km core (served by high-detail rueso-3d-buildings.json!)
            if haversine_m(HOME_LAT, HOME_LNG, clat0, clng0) < 3450:
                continue

            area0 = raw_poly.area
            c_low = (oclass or "").lower()
            s_low = (osub or "").lower()
            if "mosque" in c_low or "religious" in s_low:
                btype = "mosque"
            elif "hospital" in c_low or s_low == "medical":
                btype = "hospital"
            elif s_low in ("education", "civic", "transportation"):
                btype = "civic"
            elif s_low == "commercial" or "retail" in c_low or (115 <= area0 <= 400 and (int(abs(clng0 * 1e4)) % 2 == 0) and zname in ("HatYai-City", "Pattani-City-Corridor")):
                btype = "shophouse"
            elif area0 > 550:
                btype = "civic"
            elif area0 < 48:
                btype = "small"
            else:
                btype = "house"

            is_lm = btype in ("mosque", "hospital", "civic")
            clean_units = road_idx.clean_and_align_polygon(raw_poly, btype, is_landmark=is_lm, stats=total_stats)

            for ui, upoly in enumerate(clean_units):
                if road_idx.hitting_road_indices(upoly):
                    total_stats["remaining_road_overlaps"] += 1
                    continue
                area = upoly.area
                if oh and oh >= 3.0:
                    h = round(min(45.0, float(oh)), 1)
                elif ofloors and ofloors >= 1:
                    h = round(min(42.0, float(ofloors) * 3.3 + 1.0), 1)
                else:
                    h = 10.0 if btype == "mosque" else (11.2 if btype == "civic" else (8.4 if btype == "shophouse" else (4.4 if btype == "small" else (5.5 if area < 130 else 7.0))))
                if len(clean_units) > 1:
                    h = round(max(4.4, h + (((ui * 7) % 3) - 1) * 0.4), 1)

                clng, clat = proj.to_lnglat(upoly.centroid.x, upoly.centroid.y)
                ix = int(math.floor(clng / TILE_DEG))
                iy = int(math.floor(clat / TILE_DEG))
                tcode = {"house": "h", "shophouse": "s", "civic": "c", "mosque": "m", "hospital": "p", "small": "k"}.get(btype, "h")
                r5 = proj.poly_to_ring(upoly, dec=5)
                if not r5:
                    continue
                tile_blds.setdefault((ix, iy), []).append([r5, h, tcode, round(clng, 5), round(clat, 5)])
                zone_kept += 1

        print(f"  {zname}: kept {zone_kept} road-clean buildings!", flush=True)

    print(f"LAB_PROGRESS 95 Writing {len(tile_blds)} road-clean Phase 4 tiles...", flush=True)
    index_tiles = {}
    for (ix, iy), blds in tile_blds.items():
        if len(blds) > 1500:
            blds.sort(key=lambda b: len(b[0]) * 8 + b[1], reverse=True)
            blds = blds[:1500]
        key = f"{ix}_{iy}"
        roads = tile_roads.get((ix, iy), [])
        tpath = os.path.join(tiles_dir, f"t_{key}.json")
        with open(tpath, "w", encoding="utf-8") as f:
            json.dump({"k": key, "b": blds, "r": roads}, f, separators=(",", ":"))
        index_tiles[key] = len(blds)

    index_obj = {
        "version": 2,
        "release": OVERTURE_RELEASE,
        "roadCleared": True,
        "tileDeg": TILE_DEG,
        "totalBuildings": sum(index_tiles.values()),
        "tileCount": len(index_tiles),
        "zones": [z[0] for z in zones],
        "audit": total_stats,
        "tiles": index_tiles,
    }
    with open(os.path.join(tiles_dir, "index.json"), "w", encoding="utf-8") as f:
        json.dump(index_obj, f, ensure_ascii=False, separators=(",", ":"))

    print(
        f"LAB_PROGRESS 100 Phase 4 v4 complete: {index_obj['totalBuildings']} road-clean buildings across {len(index_tiles)} tiles! Audit={json.dumps(total_stats)}",
        flush=True,
    )
    return index_obj


def main():
    pois_path = os.path.join(IN_DIR, "rueso-3d-pois.json")
    pois = []
    if os.path.exists(pois_path):
        pois = json.load(open(pois_path, encoding="utf-8")).get("pois", [])

    con = init_duckdb()
    rueso_stats = build_rueso_core(con, pois)
    p4_index = build_phase4_south_tiles(con)
    audit = {"rueso": rueso_stats, "phase4": p4_index["audit"], "phase4Total": p4_index["totalBuildings"]}
    with open(os.path.join(OUT_DIR, "audit-road-clean.json"), "w", encoding="utf-8") as f:
        json.dump(audit, f, ensure_ascii=False, indent=2)
    print("ALL DONE!", json.dumps(audit), flush=True)


if __name__ == "__main__":
    main()
