# Baked shop: texture credits

Every source texture is CC0 1.0 (public domain dedication) from Poly Haven. The build
(`scripts/blender/build_shop.py`) tints, composes and resizes them; the floor motif, rug pattern, street view, CD spines,
record stacks, pegboard and cardboard are drawn by the build itself (original, no third-party artwork). Lightmaps are
baked from this repository's own scene.

| Asset | Source | Authors | Licence | Used for |
| --- | --- | --- | --- | --- |
| Dirty Carpet (`dirty_carpet`) | https://polyhaven.com/a/dirty_carpet | Rohit Seervi | CC0 1.0 | rug pile (normal map only; the rug pattern is original, drawn by the build) |
| Fabric Leather 02 (`fabric_leather_02`) | https://polyhaven.com/a/fabric_leather_02 | Rob Tuytel | CC0 1.0 | sofa leather |
| Plastered Wall (`plastered_wall`) | https://polyhaven.com/a/plastered_wall | Amal Kumar | CC0 1.0 | walls: warm grey plaster |
| Plastered Wall 04 (`plastered_wall_04`) | https://polyhaven.com/a/plastered_wall_04 | Rob Tuytel | CC0 1.0 | floor tiles: cement base under the encaustic motif |
| Smooth Concrete Floor (`smooth_concrete_floor`) | https://polyhaven.com/a/smooth_concrete_floor | Dimitrios Savva | CC0 1.0 | floor tiles: roughness variation of the sealed finish |
| White Stucco (`white_stucco`) | https://polyhaven.com/a/white_stucco | Amal Kumar | CC0 1.0 | ceiling tiles: mineral-fibre texture |
| Wood Table 001 (`wood_table_001`) | https://polyhaven.com/a/wood_table_001 | Dimitrios Savva, Rico Cilliers | CC0 1.0 | ceiling beams and dark trims (dark-stained timber) |
| Wood Table Worn (`wood_table_worn`) | https://polyhaven.com/a/wood_table_worn | Dimitrios Savva, Rico Cilliers | CC0 1.0 | crates, stands, counter, shelves (stained wood) |

Downloaded by `scripts/blender/fetch_textures.py` (Poly Haven API). No real album art, logo, poster or brand is used anywhere:
covers and posters are painted at runtime by `src/scene/artwork.js` (original, fictional).
