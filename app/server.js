var crypto = require('crypto'),
    fs = require('fs'),
    serverRootPath = __dirname + "/",
    myapp = require(serverRootPath +'/myapp_51pwn'),
    szSSP = serverRootPath + "static/"
    nPort = process.env['PORT'] || 2083;// 2096
/* fix 
brew services start redis
NODE_DEBUG=true node --trace-deprecation server.js
*/
var fnDecodeURIComponent = decodeURIComponent;
decodeURIComponent=function(s)
{
    try{
        return fnDecodeURIComponent(s);
    }catch(e){}
    return s;
}
process.on('uncaughtException', function(err) {
    console.log('Caught exception: ' + err);
});

var g_oRceCache = {};
// 超过1分钟就删除
function clrOld()
{
    var n = 60 * 1000,nN = new Date().getTime();
    for(var k in g_oRceCache)
    {
        var o = g_oRceCache[k];
        if(nN > o['time'] > n)delete g_oRceCache[k];
    }
}

// docker run -it --rm  -e DISPLAY=$DISPLAY -p 1443:1443 -v `pwd`/app:/app -v `pwd`/tools:/tools -v `pwd`/ca:/ca -v /tmp/.X11-unix:/tmp/.X11-unix --privileged --name='mywebapp' mywebapp /bin/sh
function logRequest(req)
{
    console.log(req.url || req.path || req.query)
}
// require("child_process").execSync("npm install -g npm;npm audit fix;");
var oMyapp = new myapp({
    serverRootPath: serverRootPath,
    webStaticPath: szSSP,
    // 单ip最大允许连接数
    singleIpMaxConnect:100,
    useHttps: true,
    caKey: serverRootPath + '../ca/privkey.pem',// "/root/.local/share/certmagic/certificates/acme-v02.api.letsencrypt.org-directory/51pwn.com/51pwn.com.key",// 
    caCert: serverRootPath + '../ca/fullchain.pem',// "/root/.local/share/certmagic/certificates/acme-v02.api.letsencrypt.org-directory/51pwn.com/51pwn.com.crt",// 
    port: nPort,
    redisAdapter:{ host: '127.0.0.1', port: 6379 },
    onError:function(e){
        console.log(e)
    },
    cbkApp:function(app)
    {
        try{ require(serverRootPath + '/im')(app); }
        catch(e){ console.log('[im] mount failed: ' + (e && e.stack || e)); }
        try{ require(serverRootPath + '/video')(app); }
        catch(e){ console.log('[video] mount failed: ' + (e && e.stack || e)); }
        // 公共频道 + SEO 页面（/ch、/ch/:slug、/sitemap.xml、/robots.txt、/api/channels）
        try{ require(serverRootPath + '/channels')(app); }
        catch(e){ console.log('[channels] mount failed: ' + (e && e.stack || e)); }
        // tfjs wasm 后端兜底：/js/tfjs-backend-wasm*.wasm -> static/model/（404 会退化成 CPU 后端把页面卡死）
        try{ require(serverRootPath + '/tfwasm')(app); }
        catch(e){ console.log('[tfwasm] mount failed: ' + (e && e.stack || e)); }
    },
    cbk4ServerAppIo:function(server,app,io)
    {
        try{ require(serverRootPath + '/channels').bindIo(io); }
        catch(e){ console.log('[channels] bindIo failed: ' + (e && e.message)); }
        require(serverRootPath + '/p2pchat').fnInit(io.of("/pChat"));
    },
    onLog:function(s)
    {
        console.log(s);
    }
});
