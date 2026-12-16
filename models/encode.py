# Run from project root with the tokenizer and text encoder from Xenova/clip-vit-base-patch32.
from tokenizers import Tokenizer
import onnxruntime as ort, numpy as np, json
tok=Tokenizer.from_file('models/tokenizer.json')
session=ort.InferenceSession('models/text_model_quantized.onnx')
groups={'Top':'T-shirt|polo shirt|button down shirt|blouse|tank top|crop top|sweater|hoodie|kurti|dress|sweatshirt','Bottom':'jeans|trousers|joggers|shorts|skirt|leggings|cargo pants','Outerwear':'jacket|blazer|trench coat|winter coat|cardigan|denim jacket','Shoes':'sneakers|boots|sandals|heels|loafers','Accessory':'handbag|backpack|baseball cap|hat|belt|scarf|sunglasses|necklace|wristwatch'}
labels=[]
def unit(x):return x/np.linalg.norm(x)
for category,words in groups.items():
 for word in words.split('|'):
  embeds=[]
  for prompt in ['a photo of {}','a product photo of {} on a white background','a photo of {} laid flat']:
   ids=tok.encode(prompt.format(word)).ids
   embeds.append(unit(session.run(None,{'input_ids':np.array([ids],np.int64)})[0][0]))
  labels.append([category,word,unit(sum(embeds)).round(6).tolist()])
with open('labels.json','w') as f:json.dump(labels,f,separators=(',',':'))
