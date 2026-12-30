# lines.sh <step> <report> <review>: the lines of both for DECISIONS and FINDINGS
for f in docs/DECISIONS.md autobuild/FINDINGS.md; do for r in "$2" "$3"; do awk -v h="Lines for $f:" 'index($0,h)==1{on=1;next} on&&/^(- |  )/{print;next} on&&/^[[:space:]]*$/{next} {on=0}' "$r"; done | node -e '
 const fs=require("fs"),f=process.argv[1],now=fs.readFileSync(f,"utf8");let n=Math.max(0,...[...now.matchAll(/^- TADM-F([0-9]+)/gm)].map(m=>+m[1]));let t=fs.readFileSync(0,"utf8");
 if(f.endsWith("FINDINGS.md"))t=t.replace(/^- (?!TADM-F[0-9])/gm,()=>`- TADM-F${++n}, `);fs.appendFileSync(f,t)' "$f"; done
