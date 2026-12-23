import AppKit
import WebKit

notificationCommand()
let verify = CommandLine.arguments.contains("--verify")
let root = Bundle.main.resourceURL!.appendingPathComponent("Board")
let store = FileManager.default.urls(for:.applicationSupportDirectory,in:.userDomainMask)[0].appendingPathComponent("FrameBoard")
let dataDir = verify ? URL(fileURLWithPath:ProcessInfo.processInfo.environment["FRAME_DATA"] ?? NSTemporaryDirectory()+"FrameBoardTest/资料") : store.appendingPathComponent("资料")
let address = URL(string: "http://127.0.0.1:" + (verify ? "17340" : "17339") + "/")!

final class Board: NSObject, NSApplicationDelegate, WKUIDelegate, WKNavigationDelegate {
    var window: NSWindow!
    var view: WKWebView!
    var server: Process?
    var started = false

    func applicationDidFinishLaunching(_ notification: Notification) {
        let config = WKWebViewConfiguration()
        config.mediaTypesRequiringUserActionForPlayback = []
        view = WKWebView(frame: NSRect(x:0,y:0,width:1360,height:880),configuration:config)
        view.uiDelegate = self
        view.navigationDelegate = self
        if verify {
            window=NSPanel(contentRect:view.frame,styleMask:[.borderless,.nonactivatingPanel],backing:.buffered,defer:false)
            window.ignoresMouseEvents=true
            window.alphaValue=0
            window.contentView=view
            window.orderBack(nil)
        }
        if !verify {
            let bar = NSMenu()
            func menu(_ title:String) -> NSMenu {
                let m=NSMenu(title:title)
                let item=bar.addItem(withTitle:title,action:nil,keyEquivalent:"")
                item.submenu=m
                return m
            }
            let app=menu("帧记")
            app.addItem(withTitle:"隐藏帧记",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
            app.addItem(withTitle:"退出帧记",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
            let file=menu("文件")
            file.addItem(withTitle:"添加视频…",action:#selector(addVideo),keyEquivalent:"o").target=self
            file.addItem(withTitle:"在访达中查看批注",action:#selector(reveal),keyEquivalent:"").target=self
            file.addItem(withTitle:"关闭窗口",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
            let edit=menu("编辑")
            for (name,action,key) in [("撤销","undo:","z"),("重做","redo:","Z"),("剪切","cut:","x"),("拷贝","copy:","c"),("粘贴","paste:","v"),("全选","selectAll:","a")] {
                edit.addItem(withTitle:name,action:Selector(action),keyEquivalent:key)
            }
            let win=menu("窗口")
            win.addItem(withTitle:"最小化",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m")
            win.addItem(withTitle:"进入全屏",action:#selector(NSWindow.toggleFullScreen(_:)),keyEquivalent:"f").keyEquivalentModifierMask=[.control,.command]
            NSApp.mainMenu=bar
            let area=NSScreen.main?.visibleFrame ?? NSRect(x:0,y:0,width:1440,height:900)
            window=NSWindow(contentRect:NSRect(x:0,y:0,width:min(1560,area.width-44),height:min(1000,area.height-70)),styleMask:[.titled,.resizable,.closable,.miniaturizable],backing:.buffered,defer:false)
            window.title="帧记 · 私人审片板"
            window.appearance=NSAppearance(named:.darkAqua)
            window.backgroundColor=NSColor(white:0.07,alpha:1)
            window.minSize=NSSize(width:880,height:620)
            window.contentView=view
            window.isReleasedWhenClosed=false
            window.center()
            window.setFrameAutosaveName("FrameBoardMain")
            window.makeKeyAndOrderFront(nil)
        }
        probe(0)
    }

    @objc func addVideo(){view.evaluateJavaScript("document.getElementById('import').click()")}
    @objc func reveal(){NSWorkspace.shared.activateFileViewerSelecting([dataDir.appendingPathComponent("批注.json")])}
    func probe(_ i:Int){
        var req=URLRequest(url:address.appendingPathComponent("ping"),cachePolicy:.reloadIgnoringLocalCacheData,timeoutInterval:1)
        req.httpMethod="GET"
        URLSession.shared.dataTask(with:req){ data,_,_ in
            DispatchQueue.main.async {
                if let d=data,String(decoding:d,as:UTF8.self).contains("frame-board-portable-1"){
                    if !self.started {self.started=true;self.view.load(URLRequest(url:address))}
                    return
                }
                if i==0 {
                    let p=Process()
                    p.executableURL=root.deletingLastPathComponent().appendingPathComponent("python/bin/python3.13")
                    do{try FileManager.default.createDirectory(at:dataDir,withIntermediateDirectories:true)}catch{self.fail(error.localizedDescription);return}
                    var env=ProcessInfo.processInfo.environment
                    env["FRAME_DATA"]=dataDir.path
                    env["PYTHONNOUSERSITE"]="1"
                    env["PYTHONDONTWRITEBYTECODE"]="1"
                    env["PYTHONPATH"]=nil
                    env["PYTHONHOME"]=nil
                    env["FRAME_MAC"]="1"
                    env["PATH"]="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:" + NSHomeDirectory() + "/.local/bin"
                    p.environment=env
                    p.arguments=[root.appendingPathComponent("review.py").path,"serve","--port",String(address.port!)]
                    p.currentDirectoryURL=root
                    let path=dataDir.appendingPathComponent("本机服务.log")
                    if !FileManager.default.fileExists(atPath:path.path){FileManager.default.createFile(atPath:path.path,contents:nil)}
                    if let log=try? FileHandle(forWritingTo:path){log.seekToEndOfFile();p.standardOutput=log;p.standardError=log}
                    self.server=p
                    do{try p.run()}catch{self.fail(error.localizedDescription);return}
                }
                if i>60{self.fail("请检查端口占用和本机服务日志。");return}
                DispatchQueue.main.asyncAfter(deadline:.now()+0.18){self.probe(i+1)}
            }
        }.resume()
    }
    func fail(_ message:String){
        if verify {print(message);stop();exit(1)}
        let a=NSAlert()
        a.messageText="未能连接到审片板"
        a.informativeText=message
        a.runModal()
        NSApp.terminate(nil)
    }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert=NSAlert()
        alert.messageText="提交给 Codex"
        alert.informativeText=message
        alert.addButton(withTitle:"提交")
        alert.addButton(withTitle:"取消")
        alert.beginSheetModal(for:window){completionHandler($0 == .alertFirstButtonReturn)}
    }
    func webView(_ webView: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let panel = NSOpenPanel()
        panel.allowsMultipleSelection=false
        panel.canChooseDirectories=false
        panel.beginSheetModal(for:window){r in completionHandler(r == .OK ? panel.urls : nil)}
    }
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let u=navigationAction.request.url
        if let url=u, url.host==address.host, url.port==address.port, url.scheme=="http", url.path.hasPrefix("/export/") {
            decisionHandler(.cancel)
            let panel=NSSavePanel()
            panel.nameFieldStringValue=url.path.hasSuffix(".frameboard.json") ? "FrameBoard.frameboard.json" : "FrameBoard-notes.zip"
            panel.beginSheetModal(for:window){result in
                guard result == .OK, let target=panel.url else{return}
                URLSession.shared.dataTask(with:url){data,response,error in
                    do {
                        guard let bytes=data, (response as? HTTPURLResponse)?.statusCode==200 else{throw URLError(.badServerResponse)}
                        try bytes.write(to:target,options:.atomic)
                    }catch{DispatchQueue.main.async{NSAlert(error:error).runModal()}}
                }.resume()
            }
            return
        }
        decisionHandler(u?.host==address.host && u?.port==address.port && u?.scheme=="http" ? .allow:.cancel)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!){
        if verify {
            DispatchQueue.main.asyncAfter(deadline:.now()+3){
                let check = """
                (() => {
                    const v=document.querySelector('video')
                    const result=[document.querySelectorAll('.card').length,v.readyState,v.currentTime,document.getElementById('tc').textContent]
                    if (v.readyState<2) return JSON.stringify(result)
                    document.getElementById('next').click()
                    return JSON.stringify(result)
                })()
                """
                webView.evaluateJavaScript(check){value,err in
                    print(value ?? "empty",err as Any)
                    DispatchQueue.main.asyncAfter(deadline:.now()+0.65) {
                        webView.evaluateJavaScript("JSON.stringify([document.querySelector('video').currentTime,document.getElementById('frame').textContent,document.getElementById('notice').hidden])"){value,err in
                            print(value ?? "empty",err as Any)
                            self.stop()
                            exit(err==nil && (value as? String)?.contains("\"F0001\",true") == true ? 0:1)
                        }
                    }
                }
            }
        }
    }
    func stop(){if let p=server,p.isRunning{p.terminate()}}
    func applicationWillTerminate(_ notification: Notification){stop()}
    func applicationShouldTerminateAfterLastWindowClosed(_ sender:NSApplication)->Bool{true}
}
let app=NSApplication.shared
let delegate=Board()
app.setActivationPolicy(verify ? .prohibited : .regular)
app.delegate=delegate
if verify { DispatchQueue.main.asyncAfter(deadline:.now()+22){delegate.fail("timeout")} }
app.run()
