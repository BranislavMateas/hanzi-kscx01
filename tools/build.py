import json,re,hashlib
P='，。？！、：；…“”()（）'
def rows(f,n):
    out=[]
    for l in open(f,encoding='utf8'):
        l=l.rstrip('\n')
        if not l or l[0]=='#':continue
        p=l.split('|');assert len(p)==n,l
        out.append(p)
    return out
def load_vocab(lex,strict=True):
    """vocab.txt -> topics and words in learning order: tier by tier, topics taking turns so related words are not learned together."""
    topics=[];by={};seen={}
    for l in open('vocab.txt',encoding='utf8'):
        l=l.rstrip('\n')
        if not l or l[0]=='#':continue
        if l.startswith('T '):
            i,t,ic=l[2:].split('|');topics.append(dict(id=i,t=t,i=ic));continue
        r,rest=l.split(' ',1);new='|' in rest
        for e in ([rest.split('|')] if new else [[w]+lex.get(w,[]) for w in rest.split()]):
            if len(e)!=4 or e[0] in seen:
                msg=f"vocab.txt: {e} {'duplicate of '+str(seen[e[0]]) if e[0] in seen else 'has no gloss'}"
                if strict:raise SystemExit(msg)
                print(msg);continue
            seen[e[0]]=(topics[-1]['id'],r)
            by.setdefault(int(r),{}).setdefault(topics[-1]['id'],[]).append(dict(zh=e[0],py=e[1],sk=e[2],en=e[3],g=topics[-1]['id'],r=int(r)))
    items=[]
    for r in sorted(by):
        # spread every topic evenly over the tier
        q=[((n+.5)/len(ws),k,w) for k,(g,ws) in enumerate(by[r].items()) for n,w in enumerate(ws)]
        items+=[w for _,_,w in sorted(q,key=lambda x:x[:2])]
    return topics,items
def main():
    lex={a:[b,c,d] for a,b,c,d in rows('lex.txt',4)}
    assert len(lex)==len(rows('lex.txt',4))
    groups=[];items=[];g=None;seen=set()
    TIME={'今天','明天','昨天','今年','明年','现在','星期一','星期四','星期五','礼拜一','礼拜二','礼拜三','礼拜四','礼拜五','礼拜六','礼拜天','周一','周二','周三','周四','周五','周六','周日','晚上','早上','上午','中午','下午'}
    PRON={'我','你','他','她','我们','你们','他们'}
    for l in open('sent.txt',encoding='utf8'):
        l=l.rstrip('\n')
        if not l or l[0]=='#':continue
        if l.startswith('G '):
            i,t,ic,k=l[2:].split('|');groups.append(dict(id=i,t=t,i=ic,k=k));g=i;continue
        p=l.split('|');raw=p[0].split();zh=''.join(raw)
        assert zh not in seen,zh;seen.add(zh)
        t=[x for x in raw if x not in P]
        for x in t:assert x in lex,'missing lex: '+x
        sid=hashlib.md5(zh.encode()).hexdigest()[:8]
        it=dict(id=sid,g=g,zh=zh,py=p[1],sk=p[2],en=p[3],t=t,a=f's_{sid}.mp3')
        if len(p)>4:it['p']=p[4]
        if len(t)>2 and ((t[0] in TIME and t[1] in PRON) or (t[0] in PRON and t[1] in TIME)) and '，' not in zh:
            it['alt']=''.join([t[1],t[0]]+t[2:])
        items.append(it)
    used={x for it in items for x in it['t']}
    print('unused lex',[k for k in lex if k not in used])
    all_lex=lex;lex={k:v for k,v in lex.items() if k in used}
    open('sentences.js','w',encoding='utf8').write('const SENT='+json.dumps(dict(groups=groups,lex=lex,items=items),ensure_ascii=False,separators=(',',':'))+';\n')
    # data.js
    src=open('orig_data.js',encoding='utf8').read().strip()
    data=json.loads(re.sub(r'^const DATA=|;\s*$','',src))
    have={c['c'] for c in data['chars']}
    tab={r[0]:r for r in rows('chars.txt',5)}
    assert len(tab)==len(rows('chars.txt',5))
    need=[]
    for it in items:
        for c in it['t']:
            for ch in c:
                if '一'<=ch<='鿿' and ch not in have and ch not in need:need.append(ch)
    wds=rows('words.txt',3)
    for z,_,_ in wds:
        for ch in z:
            if '一'<=ch<='鿿' and ch not in have and ch not in need:need.append(ch)
    print('missing mnemonic',[c for c in need if c not in tab],'extra',[c for c in tab if c not in need])
    base=len(data['lessons'])
    names={'t3':'L3: Dátum a čas','c1':'Cesta: prežitie','c2':'Cesta: jedlo','c3':'Cesta: nákupy','c4':'Cesta: doprava','c5':'Cesta: hotel','c6':'Cesta: výlety','c7':'Cesta: rozhovor','c8':'Cesta: núdza','c9':'Najčastejšie vzory','x1':'Slang'}
    order=list(names);first={}
    for it in items:
        for tok in it['t']:
            for ch in tok:
                if ch in tab and ch not in first:first[ch]=it['g']
    for z,_,_ in wds:
        for ch in z:
            if ch in tab:first[ch]='t3' if ch in first and first[ch] in('t0','t1','t2','t3') else first.get(ch,'t3')
    # top-1000 chars go in lessons of 40; appended after older lessons, whose indexes hold saved crowns
    fc=[ch for ch in need if ch in tab and first.get(ch,'')[:1]=='f']
    for n,ch in enumerate(fc):first[ch]=f'z{n//40}'
    for i in range((len(fc)+39)//40):names[f'z{i}']=f'Top 1000 · {i+1}';order.append(f'z{i}')
    # later textbook lessons go after the z lessons so published lesson indexes stay put
    for x,n in [('t4','L4: Záľuby')]:names[x]=n;order.append(x)
    lessons=[]
    for g2 in order:
        if any(v==g2 for v in first.values()):lessons.append(g2)
    data['lessons']+= [names[x] for x in lessons]
    for ch in need:
        if ch not in tab:continue
        r=tab[ch];gg=first.get(ch,'t3')
        if gg not in lessons:gg='t3'
        data['chars'].append(dict(c=ch,py=r[1],m=r[2],p=r[3],n=r[4],l=base+lessons.index(gg),a=f'ch_{ord(ch):x}.mp3'))
    # chars already in the published ../data.js keep their lesson and position, so new sentences in early groups do not shift saved crowns
    try:prev=json.loads(re.sub(r'^const DATA=|;\s*$','',open('../data.js',encoding='utf8').read().strip()))
    except OSError:prev=None
    if prev:
        cur={c['c']:c for c in data['chars']}
        # keep the published lesson list; new lesson names are appended and new chars remapped by name
        L=list(prev['lessons'])+[n for n in data['lessons'] if n not in prev['lessons']]
        old={p['c'] for p in prev['chars']}
        data['chars']=[dict(cur[c['c']],l=c['l']) for c in prev['chars'] if c['c'] in cur]+[dict(c,l=L.index(data['lessons'][c['l']])) for c in data['chars'] if c['c'] not in old]
        data['lessons']=L
    hz={w['zh'] for w in data['words']}
    wid=1800000000000
    for z,py,en in wds:
        if z in hz:continue
        data['words'].append(dict(id=wid,en=en,zh=z,py=py,a=f'kscx01_{wid}.mp3'));wid+=1
    open('data.js','w',encoding='utf8').write('const DATA='+json.dumps(data,ensure_ascii=False)+';')
    print('lessons',data['lessons'],'chars',len(data['chars']),'words',len(data['words']),'sentences',len(items),'alts',sum('alt' in x for x in items))
    import collections;print(collections.Counter(c['l'] for c in data['chars']))
    # vocab.js: the word list the app teaches by default
    topics,voc=load_vocab(json.loads(json.dumps(all_lex)))
    assert len(voc)==1000,len(voc)
    ch={c['c']:c['a'] for c in data['chars']}
    for v in voc:
        v['a']=ch.get(v['zh']) or f"v_{hashlib.md5(v['zh'].encode()).hexdigest()[:8]}.mp3"
        # shortest sentence with the word as an example, trip phrases first, classroom ones last
        ex=[it for it in items if len(it['t'])<=5 and it['g']!='x1' and ''.join(it['t'])!=v['zh'] and (v['zh'] in it['t'] or len(v['zh'])>1 and v['zh'] in it['zh'])]
        if ex:v['x']=min(ex,key=lambda it:('cft'.index(it['g'][0]),len(it['t']),len(it['zh'])))['id']
    open('vocab.js','w',encoding='utf8').write('const VOCAB='+json.dumps(dict(topics=topics,items=voc),ensure_ascii=False,separators=(',',':'))+';\n')
    print('vocab',len(voc),'with example',sum('x' in v for v in voc))
if __name__=='__main__':main()
