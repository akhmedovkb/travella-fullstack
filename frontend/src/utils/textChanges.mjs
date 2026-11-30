const tokens=text=>String(text??'').match(/\s+|[\p{L}\p{N}\p{M}]+|[^\s\p{L}\p{N}\p{M}]/gu)||[];
export function textChanges(previous,current){
 const a=tokens(previous),b=tokens(current),out=[];
 const push=(kind,text)=>{if(!text)return;const last=out.at(-1);if(last?.kind===kind)last.text+=text;else out.push({kind,text});};
 if((a.length+1)*(b.length+1)>500000){let first=0;while(first<a.length&&first<b.length&&a[first]===b[first])first++;let tail=0;while(tail<a.length-first&&tail<b.length-first&&a[a.length-1-tail]===b[b.length-1-tail])tail++;push('same',a.slice(0,first).join(''));const oldMiddle=a.slice(first,a.length-tail),newMiddle=b.slice(first,b.length-tail);if((oldMiddle.length+1)*(newMiddle.length+1)<=500000){for(const part of textChanges(oldMiddle.join(''),newMiddle.join('')))push(part.kind,part.text);}else{push('removed',oldMiddle.join(''));push('added',newMiddle.join(''));}push('same',tail?a.slice(a.length-tail).join(''):'');return out;}
 const width=b.length+1,lcs=new Uint16Array((a.length+1)*width);
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)lcs[i*width+j]=a[i]===b[j]?lcs[(i+1)*width+j+1]+1:Math.max(lcs[(i+1)*width+j],lcs[i*width+j+1]);
 let i=0,j=0;while(i<a.length||j<b.length){if(i<a.length&&j<b.length&&a[i]===b[j]){push('same',a[i]);i++;j++;}else if(i<a.length&&(j===b.length||lcs[(i+1)*width+j]>=lcs[i*width+j+1])){push('removed',a[i++]);}else push('added',b[j++]);}
 return out;
}
