const fs=require('fs'),c=require('crypto');const h=fs.readFileSync(process.argv[2],'utf8');const dj=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
const S=Buffer.from(h.match(/S="([^"]+)"/)[1],'base64'),N=+h.match(/N=(\d+)/)[1];const bits=c.pbkdf2Sync(process.env.PW,S,N,64,'sha256');
const iv=Buffer.from(dj.iv,'base64'),C=Buffer.from(dj.ct,'base64');const d=c.createDecipheriv('aes-256-gcm',bits.subarray(0,32),iv);d.setAuthTag(C.subarray(-16));
process.stdout.write(Buffer.concat([d.update(C.subarray(0,-16)),d.final()]));
