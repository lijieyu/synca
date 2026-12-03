import Foundation
import SentrySwift

/// Crash evidence only: no note content, identity, requests, replay or breadcrumbs.
enum NativeDiagnostics {
    static func start() {
        #if !DEBUG
        SentrySDK.start { options in
            options.dsn = "https://0db8bcb9dc4cd2563fdc34bfbab4e7b9@o4512536858132480.ingest.us.sentry.io/4512536866062336"
            options.environment = "production"
            options.sendDefaultPii = false
            options.maxBreadcrumbs = 0
            options.enableAutoBreadcrumbTracking = false
            options.enableNetworkBreadcrumbs = false
            options.enableNetworkTracking = false
            options.enableCaptureFailedRequests = false
            options.enableSwizzling = false
            options.enableAutoPerformanceTracing = false
            options.enableAutoSessionTracking = false
            options.enableAppHangTracking = false
            options.enableWatchdogTerminationTracking = false
            options.enableMemoryIntrospection = false
            options.enableLogs = false
            options.enableMetrics = false
            options.attachScreenshot = false
            options.attachViewHierarchy = false
            options.beforeSend = sanitize
        }
        #endif
    }

    static func sanitize(_ event: Event) -> Event? {
        guard let exceptions = event.exceptions, !exceptions.isEmpty else { return nil }
        let clean = Event(level: event.level)
        clean.eventId = event.eventId
        clean.timestamp = event.timestamp
        clean.platform = "cocoa"
        clean.releaseName = event.releaseName
        clean.dist = event.dist
        clean.environment = event.environment
        clean.tags = ["surface": "ios-native"]
        clean.exceptions = exceptions.prefix(5).map { exception in
            let type = exception.type ?? "NativeCrash"
            let safeTypes: Set<String> = ["EXC_BAD_ACCESS", "EXC_BREAKPOINT", "EXC_CRASH", "EXC_BAD_INSTRUCTION", "SIGABRT", "SIGSEGV", "SIGTRAP"]
            let result = Exception(value: "[redacted]", type: safeTypes.contains(type) ? type : "NativeCrash")
            if let stack = exception.stacktrace {
                let frames = stack.frames.suffix(100).map { frame in
                    let f = Frame()
                    f.instructionAddress = frame.instructionAddress
                    f.imageAddress = frame.imageAddress
                    f.symbolAddress = frame.symbolAddress
                    f.inApp = frame.inApp
                    return f
                }
                result.stacktrace = SentryStacktrace(frames: frames, registers: [:])
            }
            return result
        }
        clean.debugMeta = event.debugMeta?.map { image in
            let item = DebugMeta()
            item.debugID = image.debugID
            item.type = image.type
            item.imageSize = image.imageSize
            item.imageAddress = image.imageAddress
            item.imageVmAddress = image.imageVmAddress
            item.codeFile = image.codeFile.map { URL(fileURLWithPath: $0).lastPathComponent }
            return item
        }
        return clean
    }
}
