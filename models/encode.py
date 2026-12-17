# Run from project root with tokenizer.json and text_model_quantized.onnx in models/.
import json
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

tok = Tokenizer.from_file("models/tokenizer.json")
session = ort.InferenceSession("models/text_model_quantized.onnx")


def unit(x):
    return x / (np.linalg.norm(x) + 1e-8)


def encode_prompts(prompts):
    embeds = []
    for p in prompts:
        ids = tok.encode(p).ids[:77]
        vec = session.run(None, {"input_ids": np.array([ids], np.int64)})[0][0]
        embeds.append(unit(vec))
    return unit(sum(embeds)).round(5).tolist()


# Stage 1: Clean broad category prototypes (used for unconstrained zone gating)
CATEGORIES = [
    ("Top", [
        "a photo of a shirt, t-shirt, polo, sweater, hoodie, or blouse upper body top",
        "a person wearing a t-shirt, collared shirt, sweatshirt, or tank top",
        "an upper body clothing top garment",
    ]),
    ("Bottom", [
        "a photo of jeans, pants, trousers, shorts, leggings, or a skirt lower body bottom",
        "a person wearing jeans, denim shorts, cargo pants, or leggings on their legs",
        "a lower body pants or shorts garment",
    ]),
    ("Outerwear", [
        "a photo of a jacket, varsity jacket, blazer, trench coat, or winter coat outerwear",
        "a person wearing an open or zipped jacket, bomber, or coat over a shirt",
        "an outerwear jacket or coat garment",
    ]),
    ("Shoes", [
        "a close-up photo of shoes, sneakers, trainers, boots, loafers, or sandals footwear",
        "a pair of athletic sneakers or leather shoes",
        "footwear shoes on feet or on the ground",
    ]),
    ("Accessory", [
        "a photo of a handbag, side bag, crossbody bag, tote bag, backpack, cap, hat, belt, watch, or sunglasses",
        "a fashion bag or accessory product photo",
        "a shoulder bag, tote, or fashion accessory",
    ]),
]

# Stage 2: Distinct, non-overlapping fashion subtypes
GARMENT_SPECS = [
    # Tops
    ("Top", "T-shirt", ["a plain crewneck short-sleeve cotton T-shirt", "a casual round-neck tee shirt", "a loose short sleeved t-shirt with a small chest logo"]),
    ("Top", "graphic tee", ["a T-shirt with a printed graphic logo or artwork on the chest"]),
    ("Top", "polo shirt", ["a short-sleeve polo shirt with a collar and placket buttons"]),
    ("Top", "button-down shirt", ["a collared button-up woven shirt with full front buttons", "a plaid or checkered collared button-down shirt"]),
    ("Top", "blouse", ["a women's lightweight blouse top"]),
    ("Top", "tank top", ["a sleeveless tank top or athletic vest"]),
    ("Top", "crop top", ["a short cropped top ending above the waist"]),
    ("Top", "sweater", ["a knitted pullover sweater or wool jumper"]),
    ("Top", "sweatshirt", ["a long-sleeve fleece crewneck or quarter-zip sweatshirt"]),
    ("Top", "hoodie", ["a hooded sweatshirt hoodie with a hood and drawstrings"]),
    ("Top", "dress", ["a full one-piece women's dress"]),
    ("Top", "kurta", ["an Indian kurti or kurta tunic, long top with side slits over trousers"]),
    ("Top", "long sleeve tee", ["a lightweight long sleeve cotton t-shirt"]),
    ("Top", "sleeveless dress", ["a sleeveless sundress with shoulder straps"]),
    ("Top", "maxi dress", ["a long ankle-length maxi dress or gown"]),
    ("Top", "jersey", ["a sports team jersey shirt with numbers"]),
    # Bottoms
    ("Bottom", "capris", ["cropped capri pants with hems halfway down the calf and exposed ankles", "three quarter length pants ending just below the knee", "capri leggings showing the lower legs"]),
    ("Bottom", "bermuda shorts", ["knee length Bermuda shorts with bare lower legs"]),
    ("Bottom", "wide leg trousers", ["wide leg trousers or palazzo pants with a flared hem"]),
    ("Bottom", "ankle trousers", ["ankle length cropped chinos ending just above the ankle"]),
    ("Bottom", "mini skirt", ["a very short mini skirt"]),
    ("Bottom", "maxi skirt", ["a long ankle length skirt"]),
    ("Bottom", "jeans", ["a pair of classic blue or dark denim jeans", "straight or slim denim jeans"]),
    ("Bottom", "denim shorts", ["a pair of denim jean shorts or jorts ending around the knee"]),
    ("Bottom", "shorts", ["a pair of casual fabric or athletic shorts ending above or at the knee", "a pair of short pants"]),
    ("Bottom", "trousers", ["a pair of tailored straight dress trousers or chino pants"]),
    ("Bottom", "cargo pants", ["baggy military utility cargo pants with bulky flap pockets sewn on the thighs"]),
    ("Bottom", "joggers", ["a pair of cuffed fleece jogger sweatpants"]),
    ("Bottom", "leggings", ["a pair of skin-tight stretchy athletic leggings or tights"]),
    ("Bottom", "skirt", ["a mini, midi, or maxi skirt"]),
    # Outerwear
    ("Outerwear", "varsity jacket", ["a college varsity letterman bomber jacket with contrast sleeves and ribbed trim"]),
    ("Outerwear", "bomber jacket", ["a zip-up flight bomber jacket with ribbed cuffs"]),
    ("Outerwear", "leather jacket", ["a leather biker or moto jacket"]),
    ("Outerwear", "denim jacket", ["a buttoned denim trucker jacket"]),
    ("Outerwear", "puffer jacket", ["a quilted padded down puffer jacket"]),
    ("Outerwear", "jacket", ["a casual zip-up outerwear jacket"]),
    ("Outerwear", "blazer", ["a tailored structured suit blazer jacket with lapels"]),
    ("Outerwear", "trench coat", ["a long belted beige or tan trench coat"]),
    ("Outerwear", "coat", ["a long wool overcoat or winter coat"]),
    ("Outerwear", "cardigan", ["an open-front buttoned knit cardigan"]),
    # Shoes
    ("Shoes", "sneakers", ["a pair of casual lace-up sneakers, leather trainers, or running shoes", "casual brown, black, or white lace-up sneakers"]),
    ("Shoes", "boots", ["a pair of high-ankle leather boots or lace-up combat boots"]),
    ("Shoes", "loafers", ["a pair of slip-on leather dress loafers or formal shoes"]),
    ("Shoes", "sandals", ["a pair of strappy open-toe sandals or flip-flops showing bare toes"]),
    ("Shoes", "heels", ["a pair of women's high-heeled stiletto pumps"]),
    ("Shoes", "lace-up shoes", ["low cut leather lace up shoes, derby or oxford shoes with rows of metal eyelets", "a close up of casual suede lace-up shoes"]),
    ("Shoes", "running shoes", ["athletic running shoes with mesh panels and a cushioned midsole"]),
    ("Shoes", "high-top sneakers", ["ankle height high top basketball sneakers"]),
    ("Shoes", "slides", ["slip-on open toe rubber pool slides with a wide strap"]),
    ("Shoes", "flip flops", ["beach flip flop sandals with a V-shaped toe strap"]),
    ("Shoes", "flats", ["women's flat ballet shoes without a heel"]),
    # Accessories
    ("Accessory", "beanie", ["a knitted winter beanie"]),
    ("Accessory", "shoulder bag", ["a purse with a short strap resting under one arm, hobo shoulder bag"]),
    ("Accessory", "necklace", ["a necklace with pendant or chain jewelry"]),
    ("Accessory", "bracelet", ["a bracelet or bangle on the wrist"]),
    ("Accessory", "earrings", ["a pair of earrings"]),
    ("Accessory", "tie", ["formal necktie"]),
    ("Accessory", "clutch", ["a small strapless clutch evening bag held by hand"]),
    ("Accessory", "wallet", ["a small leather wallet or cardholder"]),
    ("Accessory", "side bag", ["a hanging crossbody side bag, sling bag, or shoulder messenger bag with a long strap"]),
    ("Accessory", "tote bag", ["a wide open-top tote bag or shopper handbag with two top handles"]),
    ("Accessory", "handbag", ["a purse or structured handbag with short handles held in the hand"]),
    ("Accessory", "backpack", ["a large two-strap backpack worn on the back"]),
    ("Accessory", "cap", ["a curved-brim baseball cap"]),
    ("Accessory", "hat", ["a bucket hat, fedora, or wide brim hat"]),
    ("Accessory", "belt", ["a leather waist belt with metal buckle"]),
    ("Accessory", "scarf", ["a fabric neck scarf"]),
    ("Accessory", "sunglasses", ["a pair of dark-lens sunglasses"]),
    ("Accessory", "watch", ["a wristwatch on a strap"]),
]

garments = []
for cat, name, phrases in GARMENT_SPECS:
    prompts = []
    for ph in phrases:
        prompts.extend([
            f"a photo of {ph}",
            f"a product photo of {ph}",
            f"a fashion photo of a person wearing {ph}",
        ])
    garments.append([cat, name, encode_prompts(prompts)])

# Stage 3: Pattern detection
PATTERNS = [
    ("Floral", ["a flower print fabric with many petals"]),
    ("Solid", ["solid plain single-color fabric with no pattern", "plain solid clothing"]),
    ("Striped", ["wide horizontal or vertical bold striped clothing with parallel lines", "striped rugby or sailor shirt"]),
    ("Checked", ["plaid, checkered, gingham, or tartan grid pattern button-down shirt", "blue and white checkered plaid shirt fabric"]),
    ("Graphic", ["printed graphic t-shirt with bold illustration or logo text on front"]),
]

# Stage 4: Semantic color probes (used as clean tie-breaker with foreground-masked pixels)
COLOR_SPECS = [
    ("Black", ["jet black dark clothing"]),
    ("White", ["crisp white clothing"]),
    ("Cream", ["cream off-white ivory clothing"]),
    ("Grey", ["medium heather grey clothing"]),
    ("Beige", ["beige sand tan khaki clothing"]),
    ("Brown", ["brown leather, cognac, or chocolate brown shoes or clothing"]),
    ("Navy", ["dark midnight navy blue denim or clothing"]),
    ("Blue", ["sky blue, light blue, royal blue, or medium blue denim clothing"]),
    ("Olive", ["muted olive military green clothing"]),
    ("Green", ["vibrant emerald, kelly, or forest green clothing"]),
    ("Mint", ["light pastel mint seafoam green clothing"]),
    ("Purple", ["purple violet or lavender clothing"]),
    ("Pink", ["pink rose or pastel pink clothing"]),
    ("Red", ["bright crimson red clothing"]),
    ("Orange", ["bright orange or rust clothing"]),
    ("Gold", ["mustard or gold colored fabric"]),
    ("Yellow", ["bright lemon yellow clothing"]),
    ("Burgundy", ["burgundy maroon clothing"]),
    ("Teal", ["dark teal turquoise fabric"]),
    ("Sky blue", ["pale sky blue fabric"]),
]

DETAILS = [
    ("lace", ["a close up showing the shoe tongue, eyelets and laces", "closed toe sneakers with laces", "the top of a lace up shoe"]),
    ("open", ["a close up of open toe sandal straps", "beach flip flops or slippers", "bare feet wearing strappy sandals"]),
    ("slip", ["a closed slip on shoe or loafer with no laces", "a leather moccasin or ballet flat"]),
    ("crossbody", ["a long thin adjustable shoulder strap on a small crossbody or messenger bag","a shoulder sling satchel"]),
    ("handles", ["a shopper bag with two short handles", "a structured handheld tote or handbag with handles"]),
]
out = {
    "details": [[feature, encode_prompts(phrases)] for feature, phrases in DETAILS],
    "categories": [[cat, encode_prompts(ps)] for cat, ps in CATEGORIES],
    "garments": garments,
    "patterns": [[pat, encode_prompts(ps)] for pat, ps in PATTERNS],
    "colors": [[name, encode_prompts([f"a photo of {p}" for p in ps])] for name, ps in COLOR_SPECS],
}

with open("labels.json", "w", encoding="utf-8") as f:
    json.dump(out, f, separators=(",", ":"))

print(
    f"Encoded {len(CATEGORIES)} categories, {len(garments)} garments, "
    f"{len(PATTERNS)} patterns, {len(COLOR_SPECS)} colors into labels.json"
)

# Keep the picker in sync without bundling text embeddings on the main thread.
with open("lib/catalog.json", "w", encoding="utf-8") as f:
    json.dump({cat: [t for k,t,_ in GARMENT_SPECS if k==cat] for cat,_ in CATEGORIES}, f,indent=2)
