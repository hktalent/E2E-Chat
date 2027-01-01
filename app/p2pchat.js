// var Peer = require('simple-peer'),wrtc = require('wrtc');
var fs = require('fs'), { Level } = require('level'),http = require('http'),{ spawn } = require('child_process'),crypto = require('crypto');

const https = require('https');
const { type } = require('os');
const querystring = require('querystring');

function computeHash(input) {
    const hash = crypto.createHash('sha256');
    hash.update(input);
    return hash.digest('hex');
}

const videoHub = require('./video/hub');
const videoCfg = require('./video/config');

/* 每个 socket 自己的订阅集合：谁离开只释放自己的，绝不会互相误杀 */
function VtSubs(socket){
    if(!socket.__vtSubs)socket.__vtSubs = new Set();
    return socket.__vtSubs;
}

function StopRtsp(s2,oRtsp){
    // 兼容旧调用：按源释放该 socket 的订阅（不再直接 kill 进程，交由 hub 引用计数处理）
    try{
        if(s2 && oRtsp && oRtsp[s2])delete oRtsp[s2];
    }catch(e){}
}

function RunRtsp(s1,s2,socket,oRtsp){
    if(!s1 || !s2)return;
    const subs = VtSubs(socket), sub = socket.id || 'anon';
    // 已经在订阅且仍在跑：直接通知前端可用（等价原来立即 emit RunRtspR）
    if(subs.has(s2)){
        const st0 = videoHub.get(s2);
        if(st0 && st0.state === 'running'){ socket.emit('RunRtspR',s2); return; }
    }
    videoHub.open(s1,sub).then(function(st){
        subs.add(st.id);
        oRtsp[st.id] = st;
        const notify = function(){
            try{ socket.emit('RunRtspR',st.id); }catch(e){}
            console.log('[video] RunRtspR ' + st.id.slice(0,8) + ' viewers=' + st.viewers);
        };
        if(st.state === 'running')return notify();
        Promise.resolve(st.ready || false).then(function(ok){
            if(ok)notify();
            else{
                console.warn('[video] 起流失败 ' + st.id.slice(0,8) + ': ' + (st.lastError || ''));
                try{ socket.emit('msg4One',{msg:'视频源无法播放：' + (st.lastError || '拉流失败/地址不可达'),t:3,nick:'系统公告'}); }catch(e){}
            }
        });
    }).catch(function(e){
        console.warn('[video] open 失败: ' + e.message);
        try{ socket.emit('msg4One',{msg:'视频源打开失败：' + e.message,t:3,nick:'系统公告'}); }catch(e2){}
    });
}

function RunRtsps(s,socket,oRtsp){
    const subs = VtSubs(socket);
    if(!s){
        for(const id of Array.from(subs)){
            try{ videoHub.release(id,socket.id); }catch(e){}
            subs.delete(id); delete oRtsp[id];
        }
        return;
    }
    const urls = String(s).replace(/^\s*|\s*$/gmi,"").split("\n").map(function(x){return x.trim()}).filter(Boolean);
    const want = new Set();
    for(let i=0;i<urls.length;i++){
        const k3 = computeHash(urls[i]);
        want.add(k3);
        RunRtsp(urls[i],k3,socket,oRtsp);
    }
    // 只释放自己不再需要的源（原实现会误杀其他观看者）
    for(const id of Array.from(subs)){
        if(!want.has(id)){
            try{ videoHub.release(id,socket.id); }catch(e){}
            subs.delete(id); delete oRtsp[id];
        }
    }
}

function addRtsp(s, sdp,ice, ckb) {
    // console.log("addRtsp sdp",sdp);
    console.log("addRtsp ice",ice);
    // 不再硬编码任何摄像头账号密码；如需默认源用 RTSP_DEFAULT_URL 配置
    s = s || videoCfg.defaultUrl;
    if(!videoCfg.webrtcEndpoint){
        console.warn('[video] 未配置 VIDEO_WEBRTC_ENDPOINT，跳过 WebRTC 转发（HLS 播放不受影响）');
        try{ ckb({sdp:{type:"answer",sdp:""},ice:[],error:"WebRTC 转发未启用"}); }catch(e){}
        return;
    }
    // Prepare the data
    const postData = querystring.stringify({
        url: s,
        sdp: Buffer.from(JSON.stringify({sdp:sdp,type:"offer","ice":ice})).toString('base64')
    });

    // Prepare the request options
    const options = {
        hostname: new URL(videoCfg.webrtcEndpoint).hostname,
        port: new URL(videoCfg.webrtcEndpoint).port || 80,
        rejectUnauthorized: false,
        path: new URL(videoCfg.webrtcEndpoint).pathname || '/rtsp2rtc',
        method: 'POST',
        headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Content-Length': Buffer.byteLength(postData)
        }
    };

    // Make the request
    const req = https.request(options, (res) => {
        res.setEncoding('utf8');
        let rawData = '';
        res.on('data', (chunk) => { rawData += chunk; });
        res.on('end', () => {
            try {
                const pd1 =JSON.parse(Buffer.from(rawData.replace(/\\+/gmi,"\\").replace(/"exit status 1"/g,""), 'base64').toString()); 
                ckb(pd1);// offer answer
            } catch (e) {
                console.warn(e, rawData);
            }
        });
    });

    req.on('error', (e) => {
        console.error(`problem with request: ${e.message}`);
    });

    // Write data to request body
    req.write(postData);
    req.end();
}

// const { url } = require('inspector');
/*
ln -s  /usr/share/node/lib/node_modules/stunsrv/bin/stunsrv.js /usr/local/bin/stunsrv
stunsrv 65.49.192.6 65.49.192.6 3342 5589 65.49.192.6 65.49.192.6
https://github.com/coturn/rfc5766-turn-server/blob/v3.2/INSTALL
yum install turnserver
apt install -y turnserver
adduser --system --group turnserver
ls -lah /etc/turnserver/turnserver.conf
pkill -9 turnserver
turnserver -c /etc/turnserver/turnserver.conf
netstat -anpl |grep turnserver

cat /etc/turnserver/turnserver.conf |grep -Ev "(^#)|(^$)"

https://gist.github.com/sagivo/3a4b2f2c7ac6e1b5267c2f1f59ac6c6b
*/
var channels = {},// 全局频道
    sockets = {},
    db = new Level('dbChat', { valueEncoding: 'json' }),
    dbIp = new Level('dbChatIp', { valueEncoding: 'json' });

function CheckIsPrivateIp(ip){
    return /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2[0-9]|3[0-1])\./.test(ip);
}

/* 客户端指纹id: 昵称
 { gt: 'a', limit: 10 }
 const entries = await db.iterator({ limit: 100 }).all()

for (const [key, value] of entries) {
  // ..
}
658285334_1683397015407 =  {
  ip: {
    ip: [
      '192.168.0.100:65480',
      '117.176.250.29:17218',
      '192.168.0.107:59599'
    ]
  },
  fingerprint: 658285334
}
 */
async function ListAllDb(){
    for await (const [key, value] of db.iterator({})) {
        var a = key.split('_');
        console.log(a[0], new Date(parseInt(a[1])).toLocaleString(), value);
    }
}
// ListAllDb()

// curl -sk -o- 'https://qifu-api.baidubce.com/ip/geo/v1/district?ip=39.144.137.121'|jq
function queryIp(ip){
    var oRst = null;
    return new Promise(function(resolve, reject) {
        dbIp.get(ip).then(function (value) {
            try{oRst = JSON.parse(value);}catch(e){oRst = null;}
            resolve(oRst);
        }, function (err) {
            if (!err.notFound) { resolve(null); return; }
            https.get('https://qifu-api.baidubce.com/ip/geo/v1/district?ip=' + ip, function (res) {
                if (res.statusCode != 200) { res.resume(); resolve(null); return; }
                var body = [];
                res.on('data', function (chunk) {
                    body.push(chunk);
                });
                res.on('end', function () {
                    try{
                        body = Buffer.concat(body).toString("utf-8");
                        var szRst = String(body);
                        oRst = JSON.parse(szRst).data;
                        dbIp.put(ip, JSON.stringify(oRst)).catch(function(){});
                        resolve(oRst);
                    }catch(e){resolve(null);}
                });
                res.on('error', function (e) {
                    reject(e);
                });
            }).on('error', function (e) {
                reject(e);
            });
        });
    });
}

Date.prototype.Format = function (fmt) {
    var o = {
      'M+': this.getMonth() + 1,
      'd+': this.getDate(),
      'H+': this.getHours(),
      'm+': this.getMinutes(),
      's+': this.getSeconds(),
      'S+': this.getMilliseconds()
    };
    //因为date.getFullYear()出来的结果是number类型的,所以为了让结果变成字符串型，下面有两种方法：
    if (/(y+)/.test(fmt)) {
      //第一种：利用字符串连接符“+”给date.getFullYear()+''，加一个空字符串便可以将number类型转换成字符串。
      fmt = fmt.replace(RegExp.$1, (this.getFullYear() + '').substr(4 - RegExp.$1.length));
    }
    for (var k in o) {
      if (new RegExp('(' + k + ')').test(fmt)) {
        //第二种：使用String()类型进行强制数据类型转换String(date.getFullYear())，这种更容易理解。
        fmt = fmt.replace(RegExp.$1, (RegExp.$1.length == 1) ? (o[k]) : (('00' + o[k]).substr(String(o[k]).length)));
      }
    }
    return fmt;
  };
var nOnline = 0,szP2f = "p2f.json";

// 分布式文件存储
var g_oP2f = {};
if(fs.existsSync(szP2f)){
    g_oP2f = JSON.parse(fs.readFileSync(szP2f).toString('utf-8'));
}

// /api/sgk/_count
const httpClt = (u)=>{
    var oRst = null;
    return new Promise(function(resolve, reject) {
        let oH = new URL(u);
        oH['rejectUnauthorized']=!!0;
        oH['cache'] = false;
        https.get(oH, function (res) {
            if (res.statusCode != 200) { res.resume(); resolve(null); return; }
            var body = [];
            res.on('data', function (chunk) {
                body.push(chunk);
            });
            res.on('end', function () {
                try{
                    body = Buffer.concat(body).toString("utf-8");
                    var szRst = String(body);
                    oRst = JSON.parse(szRst);
                    resolve(oRst);
                }catch(e){resolve(null);}
            });
            res.on('error', function (e) {
                console.log(e);
                reject(e);
            });
        }).on('error', function (e) {
            console.log(e);
            reject(e);
        });
    });
};

async function readIps(szfg){
    const prefix = szfg + '_';
    var aR = [];
    // db.createReadStream({
    //     gt: prefix,
    //     lte: prefix + '\xFF' 
    // })
    // .on('data', (data) => {
    //     try{
    //         var o = JSON.parse(data);
    //         aR.push(o.ip||data);
    //     }catch(e){
    //         console.log(data); 
    //     }
    // })
    // .on('error', err => {
    //     console.log('Oh my!', err)
    // })
    // .on('close', () => {
    //     // 遍历完成时的回调
    //     console.log('Stream closed') 
    // });
    // 只取当前指纹前缀下的记录，避免把其他指纹的 IP 一起带出
    for await (const [key, data] of db.iterator({ gt: prefix, lt: prefix + '\uffff' })) {
        try{
            var o = JSON.parse(data);
            aR.push(o.ip||data);
        }catch(e){
            console.log(data); 
        }
    }
    return aR;
}

function fnInit(io){
    io.on('error', (err) => {
        console.log(err);
    });
    io.on('connection', (socket) => 
{
    var oRtsp = {};
    nOnline++;
    socket.channels = {};// 当前频道
    sockets[socket.id] = socket;

    // https://github.com/nkzawa/socket.io-stream#readme
    var imgStream = {};
    // save to jpg
    // ip+dateteime
    // var stream = ss.createStream();
    // ss(socket).on('image',stream);
    // stream.pipe(fs.createWriteStream('file.txt'));
    // ss(socket).on('image',function(stream, g_LbsIps)
    // {
    //     // var filename = path.basename(data.name);
    //     console.log(stream);
    //     var szFileName = new Date().Format('yyyy-MM-dd HH:mm:ss');
    //     // imgStream = stream;
    //     // stream.pipe(fs.createWriteStream(filename));
    //     ss(socket).emit('profile-image', stream, {name: filename});
    //     fs.createReadStream(filename).pipe(stream);
    // });
    socket.on('csys', async(s,szCltFg) => {
        s = s.substr(1)

        let szOld = s,a = s.split(" ");
        s = a[0]
        let msg = "",spstr = "<br>";
        let oHlp = [
            {k:"59k",des:`社工查询。示例: @59k sfz:"110101199001011234"\n@59k phone:"13800138000"`,s:0},
            {k:"bard",des:`google bard AI 对话。示例: @bard 地球直径是多少？`,s:0},
            {k:"0nljne",des:`当前在线人信息，管理员使用。示例: @0nljne`,s:1},
            {k:"help",des:`使用帮助。示例: @help`,s:0},
        ];
        switch(s){
            case oHlp[0].k:
                if(1 < a.length)httpClt("https://127.0.0.1:8081/s?l=2&q=" + encodeURIComponent(szOld.substr(s.length + 1))).then(o=>{
                    msg = JSON.stringify(o,null," ");
                    msg = msg.replace(/\\n/gmi,"<br>")
                    msg = msg.replace(/\\t/gmi," ")
                    if(msg)socket.emit('msg4One',{"msg": "<pre>"+msg+"</pre>",t:3,"nick":"Super Vip"});
                });
                return;
                // break
            case oHlp[1].k:
                break
            case oHlp[2].k:
                for(var k in channels){
                    let v = channels[k]
                    msg += "Group: " + k  + spstr;
                    for(var i in v){
                        let v1 = v[i];
                        if(!v1)continue;
                        if(v1["nick"])msg += " Nick: " + v1["nick"] + spstr;
                        db.get(v1.fingerprint+"_*").then(function(s1){}).catch(function(e){})

                        var aIps = await readIps(v1.fingerprint);
                        if(aIps && 0 < aIps.length){
                            msg += " Ip: " + aIps.join(",") + spstr;
                        }else if(v1.conn)msg += " Ip: " + String(v1.conn.remoteAddress).replace(/.*>:/g,"") + spstr;
                        if(v1.fingerprint)msg += " Fingerprint: " + v1.fingerprint + spstr;
                    }
                    msg += spstr
                }
                break
            case oHlp[3].k:
                var x = 1;
                for(var i = 0; i < oHlp.length;i++){
                    if(!oHlp[i].s){
                        msg += `<i>${x}、${oHlp[i].k}: ${oHlp[i].des}</i>`
                        x++;
                    }
                }
                break;
        }
        msg = msg.replace(/\n/gmi,"<br>")
        msg = msg.replace(/\\t/gmi," ")
        if(msg)socket.emit('msg4One',{"msg": msg,t:3,"nick":"Super Vip"});
    });

    if(!fs.existsSync('resImg'))fs.mkdirSync('resImg');
    
    // 保存照片,需要考虑存储空间不足的情况
    socket.on('saveImg', (data) => {
        var szFileName = new Date().Format('yyyy-MM-dd_HH.mm.ss');
        var o = Buffer.from(data.substr(23),'base64')
        fs.writeFileSync("resImg/" + szFileName + '.jpg',o)
    });

    // 分布式文件 magnet:?xt=urn:btih:2 信息
    socket.emit('p2f', g_oP2f);

    // date nick channel fingerprint， 这些信息嵌入到保存的图片文件中
    socket.on("svCurImgInfo",function(oM1){
        // console.log(oM1);
        socket.CurImgInfo = oM1;
    });
    socket.on("ocerror",function(s){
        console.error(s);
    });

    // 需要考虑空间不足的情况
    // 剩余空间不足1G时，删除最早的文件，空间还是不足，不保存文件
    socket.on('saveVideo', (data) => {
        var szFileName = new Date().Format('yyyy-MM-dd_HH.mm.ss'),oD = data['videoDataURL'];
        var n1 = oD.indexOf(';base64,') + 8;
        console.log([oD.length,oD.substr(0,n1)]);
        var o = Buffer.from(oD.substr(n1),'base64')
        fs.writeFileSync("resImg/" + szFileName + '.webm',o)
        oD = null;o = null;data=null; // 释放内存
    });
    // 获取过去保存的昵称，通过浏览器指纹的唯一性
    socket.on("getNick",function(s,s2){
        if(s){
            if(!s2){
                db.get(s).then(function(s1){
                    if(s1){
                        if(typeof s1 != "string")s1 = JSON.parse(s1);
                        // console.log("setNick: ",s1)
                        socket.emit("setNick",s1);
                    }
                }).catch(function(e){})
            }else{
                // console.log("getNick: ",s2)
                db.put(s,String(s2)).catch(function(e){console.log(e)})
            }
        }
    })

    //console.log("["+ socket.id + "] connection accepted");
    socket.on('disconnect', () => {
        nOnline--;
        for (const channel in socket.channels) {
            part(channel);
        }
        // console.log("["+ socket.id + "] disconnected");
        delete sockets[socket.id];
        // 只回收该 socket 自己订阅的视频源（原实现会误伤其他观看者）
        try{ videoHub.releaseAll(socket.id); }catch(e){}
        try{ socket.__vtSubs && socket.__vtSubs.clear(); }catch(e){}
    });
    // 添加 p2p 信息
    socket.on('p2f', (s) => {
        g_oP2f[s]=1;
        fs.writeFileSync(szP2f,JSON.stringify(g_oP2f));
    });
    // 后台运行 rtsp
    socket.on('RunRtsp', function(s){
        console.log(s);
        RunRtsps(s,socket,oRtsp);
    });
    
    socket.on('leave', (config) => {
        // 走统一的 part 逻辑，避免退出后仍残留在频道成员表中
        part(config.channel);
    })
    // 客户端检测到与某个 peer 的 WebRTC 连接彻底失败（移动网络切换、ICE 失败）时，
    // 请求服务端让双方强制重建这对连接；由 socket.id 字典序决定谁是 offer 方，避免双方同时 offer 冲突
    socket.on('repeer', (config) => {
        try{
            if(!config)return;
            var ch = config.channel, pid = config.peer_id;
            if(!ch || !pid || !channels[ch])return;
            var oC = channels[ch];
            if(!oC[socket.id] || !oC[pid])return;
            var bOffer = String(socket.id) > String(pid);
            oC[pid].emit('addPeer', {'peer_id': socket.id, 'should_create_offer': !bOffer, 'userdata': {'nick': socket.nick}, 'nOnline': nOnline, 'force': true});
            socket.emit('addPeer', {'peer_id': pid, 'should_create_offer': bOffer, 'userdata': {'nick': oC[pid].nick}, 'nOnline': nOnline, 'force': true});
            console.log('[repeer] ' + socket.id + ' <-> ' + pid);
        }catch(e){ console.log('[repeer]', e && e.message); }
    })
    var oSelfXx = {'826548212':1, '492752905':1, '1117383528':1}
    var g_ggM = {},g_sMsg = `<w class=smsg>欢迎使用安全、私密（高强度加密）、无监管、零注册的聊天系统,管理员提醒您:<br>
1、尽量使用手机网络,不要使用Wi-Fi,那样会暴露你的准确ip位置,而手机网络的 ip 是动态的<br>
2、使用本系统的电脑、手机不要安装微信、QQ、搜狗输入法等国产软件,这些软件可能会暗中收集你的信息、安全得不到保障<br>
3、开车时可以约定所有人同时使用视频聊天系统<br>
4、建议您升级成为本系统的 VIP,将获得更多的安全保障</w>`
    socket.on('join', (config) => {
        // console.log("["+ socket.id + "] join ", config);
        const channel = config.channel;
        const userdata = config.userdata;
        if(config.f)socket.fingerprint = config.f
        socket.nick = userdata.nick; 
        // console.log(socket.conn.remoteAddress)
        // 允许多次join 和 addpeer ,短线重连时允许的
        // if (channel in socket.channels) {
        //     console.log("["+ socket.id + "] ERROR: already joined ", channel);
        //     return;
        // }

        if (!(channel in channels)) {
            channels[channel] = {};
        }
        let oC = channels[channel];
        
        var o1 = {'peer_id': socket.id, 'should_create_offer': false,'userdata':userdata,"nOnline":nOnline},nCnt01 = 0,nCnt02 = 0;
        // 同一 socket 再次 join（客户端重连对齐/网络恢复 resync）：要求双方强制重建连接
        var bRejoin = !!socket.channels[channel];
        for (var id in oC) {
            // 断线重连或重复 join 时 oC 里已经有自己，跳过，否则会把"自己"当成别人发给自己，
            // 前端成员列表就会显示成 "昵称 | 昵称"
            if (id === socket.id) continue;
            var o2 = {'peer_id': socket.id, 'should_create_offer': false,'userdata':userdata,"nOnline":nOnline};
            if (bRejoin) o2.force = true;
            oC[id].emit('addPeer', o2);// 向其他人发送自己的信息
            var o3 = {'peer_id': id, 'should_create_offer': true,'userdata':{'nick':oC[id].nick},"nOnline":nOnline};
            if (bRejoin) o3.force = true;
            socket.emit('addPeer', o3);// 向自己发送其他人的信息
        }

        oC[socket.id] = socket;
        socket.channels[channel] = channel;
        // console.log("["+ socket.id + "] joined ", channel);
        
        // 自己，就默认开启视频记录
        if(oSelfXx[userdata.nick]){
            try{
                nCnt01 = Object.keys(channels).length;
                for(var x in channels){
                    nCnt02+=Object.keys(channels[x]).length;
                }
                socket.emit('msg4One',{"msg": "当前 " + nCnt01 + " 频道 " + nCnt02 + " 人在线",t:3,"nick":"系统公告"});
            }catch(e){
                console.log(e)
            }
        }
    });

    // 离开调用
    const part = (channel) => {
        //console.log("["+ socket.id + "] part ");
        if (!(channel in socket.channels)) {
            return;
        }

        delete socket.channels[channel];
        delete channels[channel][socket.id];

        for (var id in channels[channel]) {
            channels[channel][id].emit('removePeer', {'peer_id': socket.id});
            socket.emit('removePeer', {'peer_id': id});
        }
        // 频道空了自己回收，避免 channels 无限增长
        if (!Object.keys(channels[channel]).length) delete channels[channel];
    }
    socket.on('part', part);
    // 保存客户端的信息：fingerprint、ip
    socket.on('svClientInfo', function(o,szCltFg,aMacIps,oSdMsg){
        if(o.ip){
            if(!!oSdMsg){
                var o7=oSdMsg;
                for (var k in o7){
                    o[k] = o7[k];
                }
            }
            if(!!aMacIps)o["macIps"] = aMacIps;
            if(szCltFg)o["fingerprint"] = szCltFg;// 客户端 指纹信息
            // 使用 let 保证回调里拿到的是当前下标，而不是循环结束后的值
            for(let i = 0; i < o.ip.length; i++){
                if(!CheckIsPrivateIp(o.ip[i])){
                    queryIp(o.ip[i]).then(function(o1){
                        if(o1){
                            o.ip[i] = o1;
                            socket.emit('onIpInfo', {"t":0,'ip': o.ip[i],"isp":o1.isp,"prov":o1.prov,"city":o1.city});
                        }
                    }).catch(function(){})
                }
            }
            // 可以考虑 查了 ip 的归宿信息一起保存
            console.log(o);
            db.put(szCltFg + "_" + new Date().getTime(),o).catch(function(e){console.log(e)});
            // 发公告，每个人每天只发1次
            if(!g_ggM[szCltFg]){
                g_ggM[szCltFg] = 1;
                socket.emit('msg4One',{ "nick":'系统公告',t:3,msg:g_sMsg})
                setTimeout(function(){
                    delete g_ggM[szCltFg];
                },1000 * 60 *60 * 24)
            }
        }
    });
    
    socket.on('msg4One', function(o){
        if(socket.id == o.peer_id){// 不能给自己发消息
            console.log("msg4One socket.id == o.peer_id",o.peer_id);
            return
        }
        if(o.peer_id && sockets[o.peer_id]){
            sockets[o.peer_id].emit('msg4One', o);
        }else{
            console.log("msg4One 没有找到有效 的 sockets",o.peer_id)
        }
    });
    socket.on('relayICECandidate', (config) => {
        let peer_id = config.peer_id;
        let ice_candidate = config.ice_candidate;
        socket.ice=socket.ice||[];
        socket.ice.push(ice_candidate);
        // console.log("relayICECandidate ice:",ice_candidate);
        //console.log("["+ socket.id + "] relaying ICE candidate to [" + peer_id + "] ", ice_candidate);
        let o = {'peer_id': socket.id, 'ice_candidate': ice_candidate};
        if (peer_id in sockets) {
            sockets[peer_id].emit('iceCandidate', o);
        }
    });

    socket.on('relaySessionDescription', (config) => {
        let peer_id = config.peer_id;
        let oSd = config.session_description;
        // console.log("relaySessionDescription ==> ["+ socket.id + "] relaying session description to [" + peer_id + "] ", session_description);
        let o = {'peer_id': socket.id, 'session_description': oSd};
        // if (peer_id in sockets) {
        //     sockets[peer_id].emit('sessionDescription', o);
        // }
        // addPeerCbk({peer_id:"xxxxx",userdata:{nick:"kt"},should_create_offer:true});
        if(peer_id == "xxxxx"){
            console.log("relaySessionDescription ==> addRtsp");
            addRtsp("",oSd,socket.ice||config.ice,function(s){
                o = {'peer_id': peer_id, 'session_description': s.sdp,"ice":s.ice};
                // console.log("send sessionDescription "+peer_id);
                socket.emit('sessionDescription', o);
            })
        }else if (peer_id in sockets) {
            sockets[peer_id].emit('sessionDescription', o);
        }
    });
});
}
module.exports={fnInit:fnInit}
