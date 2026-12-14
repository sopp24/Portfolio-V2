# Baked shop: texture credits

Every source texture is CC0 1.0 (public domain dedication) from Poly Haven. The build
(`scripts/blender/build_shop.py`, `exterior.py`) tints, composes and resizes them; the floor motif, rug pattern, CD spines,
record stacks, pegboard, cardboard, awning stripes, foliage, the facades across the street (windows, shutters, shopfronts
without lettering), the view through the back window and the sky (Blender's physical sky model + drawn clouds) are drawn
by the build itself (original, no third-party artwork). Lightmaps and the light volume are baked from this repository's own scene.

| Asset | Source | Authors | Licence | Used for |
| --- | --- | --- | --- | --- |
| Asphalt 02 (`asphalt_02`) | https://polyhaven.com/a/asphalt_02 | Rob Tuytel | CC0 1.0 | exterior: road asphalt |
| Bark Platanus (`bark_platanus`) | https://polyhaven.com/a/bark_platanus | Dimitrios Savva | CC0 1.0 | exterior: plane-tree trunk |
| Concrete Pavement (`concrete_pavement`) | https://polyhaven.com/a/concrete_pavement | Charlotte Baglioni | CC0 1.0 | exterior: pavement slabs |
| Dirty Carpet (`dirty_carpet`) | https://polyhaven.com/a/dirty_carpet | Rohit Seervi | CC0 1.0 | rug pile (normal map only; the rug pattern is original, drawn by the build) |
| Fabric Leather 02 (`fabric_leather_02`) | https://polyhaven.com/a/fabric_leather_02 | Rob Tuytel | CC0 1.0 | sofa leather |
| Granite Tile (`granite_tile`) | https://polyhaven.com/a/granite_tile | Charlotte Baglioni | CC0 1.0 | exterior: stone plinth, sills, kerb |
| Large Red Bricks (`large_red_bricks`) | https://polyhaven.com/a/large_red_bricks | Rob Tuytel | CC0 1.0 | exterior: the brick facade of the shop's building and its neighbours |
| Plaster Grey 04 (`plaster_grey_04`) | https://polyhaven.com/a/plaster_grey_04 | Rob Tuytel | CC0 1.0 | exterior: rendered facades across the street (tinted, with windows drawn by the build) |
| Plastered Wall (`plastered_wall`) | https://polyhaven.com/a/plastered_wall | Amal Kumar | CC0 1.0 | walls: warm grey plaster |
| Plastered Wall 04 (`plastered_wall_04`) | https://polyhaven.com/a/plastered_wall_04 | Rob Tuytel | CC0 1.0 | floor tiles: cement base under the encaustic motif |
| Smooth Concrete Floor (`smooth_concrete_floor`) | https://polyhaven.com/a/smooth_concrete_floor | Dimitrios Savva | CC0 1.0 | floor tiles: roughness variation of the sealed finish |
| White Stucco (`white_stucco`) | https://polyhaven.com/a/white_stucco | Amal Kumar | CC0 1.0 | ceiling tiles: mineral-fibre texture |
| Wood Table 001 (`wood_table_001`) | https://polyhaven.com/a/wood_table_001 | Dimitrios Savva, Rico Cilliers | CC0 1.0 | ceiling beams and dark trims (dark-stained timber) |
| Wood Table Worn (`wood_table_worn`) | https://polyhaven.com/a/wood_table_worn | Dimitrios Savva, Rico Cilliers | CC0 1.0 | crates, stands, counter, shelves (stained wood) |

Downloaded by `scripts/blender/fetch_textures.py` (Poly Haven API). No real album art, logo, poster or brand is used anywhere:
covers and posters are painted at runtime by `src/scene/artwork.js` (original, fictional); the shop's fascia lettering is
painted at runtime too (`src/scene/shop.js`).
