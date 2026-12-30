;(()=>{let k=0;self.addEventListener('fetch',e=>{if(!globalThis.gc||e.request.url.includes('/api'))return;const n=++k;if(n%7===0)setTimeout(()=>gc(),n%5)})})();
