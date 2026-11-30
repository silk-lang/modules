import sys,re,bisect,collections,capstone
# hot.py ERR CG K [ssa|asm]: the K-th hottest optimized function of a callgrind --dump-instr=yes run
# with --jit-dump, its SSA instructions with their instruction counts (asm: and their machine code).
err,cgf,which=sys.argv[1],sys.argv[2],int(sys.argv[3])
regions=[];cur=None;pending=[]
for l in open(err,errors='replace'):
    if l.startswith('jit: optimized ssa'): cur=[];continue
    if l.startswith('jit: optimized map'):
        p=l.split()[3:];pending.append(([int(x) for x in p[:-1]],int(p[-1]),cur));cur=None;continue
    if cur is not None and l.startswith('  '): cur.append(l.rstrip());continue
    m=re.match(r'jit: optimized code at (\d+) ([0-9a-f]+)',l)
    if m:
        o,e,i=pending.pop(0);regions.append((int(m.group(1)),bytes.fromhex(m.group(2)),o,e,i))
cost=collections.Counter();addr=0;after=False
for l in open(cgf):
    if l.startswith('calls='): after=True;continue
    f=l.split()
    if not f: continue
    a=f[0]
    if a.startswith('0x'): addr=int(a,16)
    elif a[0]=='+' and a[1:].isdigit(): addr+=int(a[1:])
    elif a[0]=='-' and a[1:].isdigit(): addr-=int(a[1:])
    elif a=='*': pass
    else: continue
    if after: after=False;continue
    if len(f)>=3: cost[addr]+=int(f[2])
tot=[(sum(cost[a] for a in range(r[0],r[0]+len(r[1]))),k) for k,r in enumerate(regions)]
tot.sort(reverse=True)
print([ (t,k) for t,k in tot[:6]])
t,k=tot[which]
base,code,offs,end,insts=regions[k]
md=capstone.Cs(capstone.CS_ARCH_X86,capstone.CS_MODE_64)
dis=list(md.disasm(code,0))
mode=sys.argv[4] if len(sys.argv)>4 else 'ssa'
for j,ins in enumerate(insts):
    lo=offs[j]; hi=offs[j+1] if j+1<len(offs) else end
    c=sum(cost[base+o] for o in range(lo,hi))
    print('%11d  %s'%(c,ins))
    if mode=='asm' and c>0:
        for d in dis:
            if lo<=d.address<hi: print('        %9d   %-6s %s'%(cost[base+d.address],d.mnemonic,d.op_str))
