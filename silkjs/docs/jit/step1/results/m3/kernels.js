function mix(n){var a=1,b=2,c=3,d=4,e=5;for(var i=0;i<n;i++){a=(a^(b<<3))&0xffff;b=(b+(c>>1))|0;c=(c^d)&0x3fff;d=(d*3+e)&0xfff;e=(e+a)&0xff}return a+b+c+d+e}
function tri(n){var t=0;for(var i=0;i<n;i++){for(var j=0;j<i;j++){t=(t+(i*j))&0xfffff}}return t}
function collatz(n){var steps=0;for(var k=1;k<n;k++){var x=k;while(x!=1){if((x&1)==0){x=x>>1}else{x=x*3+1}steps=steps+1}}return steps}
var r=0;
for (var q=0;q<40;q++){ r=(r+mix(100000)+tri(300)+collatz(3000))|0 }
print(r);
