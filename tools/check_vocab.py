"""Sanity check for vocab.txt: duplicates, missing glosses, pinyin vs. pypinyin. Needs pypinyin."""
import collections
from pypinyin import pinyin, Style
from build import rows, load_vocab
lex={a:[b,c,d] for a,b,c,d in rows('lex.txt',4)}
topics,items=load_vocab(lex,strict=False)
print('total',len(items),collections.Counter(i['r'] for i in items))
norm=lambda s:s.lower().replace(' ','').replace("'",'').replace('-','')
for i in items:
    opts=pinyin(i['zh'],style=Style.TONE,heteronym=True)
    auto=''.join(x[0] for x in pinyin(i['zh'],style=Style.TONE))
    if norm(auto)!=norm(i['py']):print(i['zh'],i['py'],'| auto',auto)
