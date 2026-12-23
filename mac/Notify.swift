import AppKit
import UserNotifications

// Short-lived helper mode of the signed app. It never opens a window.
func notificationCommand() {
    let argv = CommandLine.arguments
    guard argv.count >= 2, argv[1].hasPrefix("--notify-") else { return }
    NSApplication.shared.setActivationPolicy(.prohibited)
    let center = UNUserNotificationCenter.current()
    func report(_ status:String) -> Never {
        FileHandle.standardOutput.write(Data((status + "\n").utf8))
        exit(0)
    }
    func check() {
        center.getNotificationSettings { s in
            switch s.authorizationStatus {
            case .authorized, .provisional, .ephemeral:
                if argv[1] == "--notify-send" && argv.count == 5 {
                    let content = UNMutableNotificationContent()
                    content.title = argv[3]
                    content.body = argv[4]
                    content.sound = .default
                    let request = UNNotificationRequest(identifier:argv[2],content:content,trigger:nil)
                    center.add(request) { error in
                        if let e=error { fputs(e.localizedDescription+"\n",stderr); report("error") }
                        DispatchQueue.main.asyncAfter(deadline:.now()+0.25){report("sent")}
                    }
                } else { report("enabled") }
            case .denied: report("denied")
            case .notDetermined:
                if argv[1] == "--notify-enable" {
                    center.requestAuthorization(options:[.alert,.sound]) { granted,error in
                        if let e=error { fputs(e.localizedDescription+"\n",stderr);report("error") }
                        report(granted ? "enabled":"denied")
                    }
                } else { report("ask") }
            @unknown default: report("error")
            }
        }
    }
    DispatchQueue.main.async { check() }
    DispatchQueue.main.asyncAfter(deadline:.now() + (argv[1]=="--notify-enable" ? 90:8)){report("timeout")}
    RunLoop.main.run()
    exit(1)
}
