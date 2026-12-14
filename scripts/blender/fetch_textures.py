"""Download the CC0 source textures of the baked shop from Poly Haven (https://polyhaven.com, licence CC0 1.0).

    python3 scripts/blender/fetch_textures.py          # (plain Python 3, standard library only)

Files land in scripts/blender/.cache/polyhaven/<asset>/ (git-ignored), with an info.json per asset (name, authors) that
build_shop.py copies into assets/shop/CREDITS.md. Already downloaded files are skipped, so the command is cheap to re-run.
The shipped textures are NOT these files: build_shop.py composes, tints and resizes them into assets/shop/tex/.
"""
import json
import os
import sys
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, ".cache", "polyhaven")
API = "https://api.polyhaven.com"
RES = "1k"
UA = {"User-Agent": "shop-texture-fetch/1.0 (static site build script)"}   # the API refuses urllib's default agent

# asset id -> maps to fetch (Poly Haven map keys) and what the build uses it for
ASSETS = {
    "plastered_wall": (["Diffuse", "nor_gl"], "walls: warm grey plaster"),
    "plastered_wall_04": (["Diffuse", "nor_gl"], "floor tiles: cement base under the encaustic motif"),
    "smooth_concrete_floor": (["Rough"], "floor tiles: roughness variation of the sealed finish"),
    "white_stucco": (["Diffuse", "nor_gl"], "ceiling tiles: mineral-fibre texture"),
    "wood_table_worn": (["Diffuse", "nor_gl"], "crates, stands, counter, shelves (stained wood)"),
    "wood_table_001": (["Diffuse"], "ceiling beams and dark trims (dark-stained timber)"),
    "fabric_leather_02": (["Diffuse", "nor_gl"], "sofa leather"),
    "dirty_carpet": (["nor_gl"], "rug pile (normal map only; the rug pattern is original, drawn by the build)"),
    # exterior (storefront, street)
    "large_red_bricks": (["Diffuse", "nor_gl"], "exterior: the brick facade of the shop's building and its neighbours"),
    "concrete_pavement": (["Diffuse", "nor_gl"], "exterior: pavement slabs"),
    "asphalt_02": (["Diffuse"], "exterior: road asphalt"),
    "granite_tile": (["Diffuse"], "exterior: stone plinth, sills, kerb"),
    "plaster_grey_04": (["Diffuse"], "exterior: rendered facades across the street (tinted, with windows drawn by the build)"),
    "bark_platanus": (["Diffuse", "nor_gl"], "exterior: plane-tree trunk"),
}


def fetch(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0:
        return False
    tmp = dest + ".part"
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r, open(tmp, "wb") as f:
        f.write(r.read())
    os.replace(tmp, dest)
    return True


def get_json(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


def main():
    os.makedirs(CACHE, exist_ok=True)
    count = 0
    for asset, (maps, use) in ASSETS.items():
        folder = os.path.join(CACHE, asset)
        os.makedirs(folder, exist_ok=True)
        info_path = os.path.join(folder, "info.json")
        if not os.path.exists(info_path):
            info = get_json(f"{API}/info/{asset}")
            files = get_json(f"{API}/files/{asset}")
            keep = {"id": asset, "name": info.get("name"), "authors": list((info.get("authors") or {}).keys()),
                    "url": f"https://polyhaven.com/a/{asset}", "license": "CC0 1.0", "use": use, "files": {}}
            for m in maps:
                keep["files"][m] = files[m][RES]["jpg"]["url"]
            with open(info_path, "w") as f:
                json.dump(keep, f, indent=1)
        with open(info_path) as f:
            info = json.load(f)
        for m, url in info["files"].items():
            dest = os.path.join(folder, os.path.basename(url))
            if fetch(url, dest):
                count += 1
                print("  +", os.path.relpath(dest, HERE))
    print(f"textures: {count} downloaded, cache {os.path.relpath(CACHE, os.getcwd())}")


if __name__ == "__main__":
    sys.exit(main())
