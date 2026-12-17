"""Train an auxiliary regularized linear classifier on frozen local CLIP features.

Supply the second ashraq/fashion-product-images-small train parquet shard as
models/train.parquet. Requires duckdb, Pillow, numpy and onnxruntime.
No training images or per-image embeddings are bundled in the application.
"""
import io, json, hashlib
from pathlib import Path
import duckdb
import numpy as np
import onnxruntime as ort
from PIL import Image

types = {
 "Tshirts":"T-shirt","Shirts":"button-down shirt","Casual Shoes":"sneakers",
 "Watches":"watch","Sports Shoes":"running shoes","Kurtas":"kurta","Tops":"blouse",
 "Handbags":"handbag","Heels":"heels","Sunglasses":"sunglasses","Wallets":"wallet",
 "Flip Flops":"flip flops","Sandals":"sandals","Belts":"belt","Backpacks":"backpack",
 "Formal Shoes":"lace-up shoes","Jeans":"jeans","Shorts":"shorts","Trousers":"trousers",
 "Flats":"flats","Dresses":"dress","Earrings":"earrings","Track Pants":"joggers",
 "Clutches":"clutch","Sweatshirts":"sweatshirt","Sweaters":"sweater","Ties":"tie","Caps":"cap",
 "Jackets":"jacket","Capris":"capris","Leggings":"leggings","Necklace and Chains":"necklace",
 "Skirts":"skirt","Scarves":"scarf","Bracelet":"bracelet","Messenger Bag":"side bag"
}
settings=ort.SessionOptions()
settings.intra_op_num_threads=4
sess=ort.InferenceSession("public/assets/clip.onnx",settings)
def embed(raw):
    im=Image.open(io.BytesIO(raw)).convert("RGB")
    scale=224/max(im.size)
    w,h=[round(x*scale) for x in im.size]
    c=Image.new("RGB",(224,224),(128,128,128))
    c.paste(im.resize((w,h), Image.Resampling.BILINEAR),((224-w)//2,(224-h)//2))
    z=(np.asarray(c)/255.-[.48145466,.4578275,.40821073])/[.26862954,.26130258,.27577711]
    r=sess.run(None,{"pixel_values":z.transpose(2,0,1).astype(np.float32)[None]})[0][0]
    return r/np.linalg.norm(r)

# SHA256 of the catalog product images reserved for browser checks.
holdout={bytes.fromhex(s) for s in Path('tools/held-out-products.txt').read_text().split()}
examples=[]
for article,label in types.items():
    rows=duckdb.execute("SELECT image.bytes FROM 'models/train.parquet' WHERE articleType=? ORDER BY id",[article]).fetchall()
    seen=set()
    vs=[]
    for row in rows:
        key=hashlib.sha256(row[0]).digest()
        if key in holdout or key in seen:continue
        seen.add(key)
        vs.append(embed(row[0]))
        if len(vs)>=48:break
    examples.append(vs)
    print(article,len(vs),flush=True)
X=np.vstack([a[:-6] for a in examples])
y=np.repeat(np.arange(len(types)),[len(a)-6 for a in examples])
Xtest=np.vstack([a[-6:] for a in examples])
Y=np.eye(len(types))[y]
def train(reg):
    center=X.mean(axis=0)
    A=X-center
    weights=np.linalg.solve(A.T@A+reg*np.eye(A.shape[1]), A.T@Y)
    bias=-center@weights
    return weights,bias
W,b=train(.35)
S=Xtest@W+b
gt=np.repeat(np.arange(len(types)),6)
print("Train",len(X),"test",len(gt),"top1",sum(S.argmax(axis=1)==gt),"top3",sum(g in row.argsort()[-3:] for row,g in zip(S,gt)))
print(dict(zip(types,(S.argmax(axis=1)==gt).reshape(-1,6).sum(axis=1).tolist())))
Path('workers/products.json').write_text(json.dumps([[label,round(float(b[j]),6),W[:,j].round(6).tolist()] for j,label in enumerate(types.values())],separators=(',',':')))
