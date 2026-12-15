import Flutter
import UIKit
import AVFAudio

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate {
  static weak var shared: AppDelegate?
  private var nativeChannel: FlutterMethodChannel?
  private var pendingOAuthCallbackUrl: String?
  private var audioSessionActive = false
  private var reportedPlaying = false
  private var audioSessionInterrupted = false
  private var audioSessionObserversInstalled = false

  deinit {
    NotificationCenter.default.removeObserver(self)
  }

  private func installAudioSessionObservers() {
    guard !audioSessionObserversInstalled else { return }
    audioSessionObserversInstalled = true
    let center = NotificationCenter.default
    center.addObserver(
      self,
      selector: #selector(handleAudioSessionInterruption(_:)),
      name: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance()
    )
    center.addObserver(
      self,
      selector: #selector(handleMediaServicesReset(_:)),
      name: AVAudioSession.mediaServicesWereResetNotification,
      object: AVAudioSession.sharedInstance()
    )
  }

  @objc private func handleAudioSessionInterruption(_ notification: Notification) {
    guard let userInfo = notification.userInfo,
          let rawType = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
          let type = AVAudioSession.InterruptionType(rawValue: rawType) else {
      return
    }
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      switch type {
      case .began:
        self.audioSessionInterrupted = true
        self.audioSessionActive = false
        self.reportedPlaying = false
      case .ended:
        // 不在中断结束时自动抢焦点，仅解除中断锁，待网页主动恢复播放时再激活会话
        self.audioSessionInterrupted = false
      @unknown default:
        break
      }
    }
  }

  @objc private func handleMediaServicesReset(_ notification: Notification) {
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      self.audioSessionInterrupted = false
      self.audioSessionActive = false
      self.reportedPlaying = false
    }
  }

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    AppDelegate.shared = self
    installAudioSessionObservers()
    if let url = launchOptions?[.url] as? URL {
      _ = handleIncomingOAuthUrl(url)
    }
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  override func application(
    _ app: UIApplication,
    open url: URL,
    options: [UIApplication.OpenURLOptionsKey: Any] = [:]
  ) -> Bool {
    if handleIncomingOAuthUrl(url) {
      return true
    }
    return super.application(app, open: url, options: options)
  }

  @discardableResult
  func handleIncomingOAuthUrl(_ url: URL) -> Bool {
    guard url.scheme?.lowercased() == "openmusic",
          url.host?.lowercased() == "auth" else {
      return false
    }
    if url.path != "/callback" {
      return true
    }
    let rawUrl = url.absoluteString
    pendingOAuthCallbackUrl = rawUrl
    DispatchQueue.main.async { [weak self] in
      guard let self = self else { return }
      self.nativeChannel?.invokeMethod("oauthCallback", arguments: ["url": rawUrl]) { [weak self] response in
        if let dict = response as? [String: Any],
           dict["delivered"] as? Bool == true,
           self?.pendingOAuthCallbackUrl == rawUrl {
          self?.pendingOAuthCallbackUrl = nil
        }
      }
    }
    return true
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    AppDelegate.shared = self
    installAudioSessionObservers()
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    let channel = FlutterMethodChannel(
      name: "com.openmusic.app/native",
      binaryMessenger: engineBridge.applicationRegistrar.messenger()
    )
    nativeChannel = channel
    channel.setMethodCallHandler { [weak self] call, result in
      guard let self = self else { return result(FlutterMethodNotImplemented) }
      do {
        switch call.method {
        case "consumePendingOAuthCallback":
          let pending = self.pendingOAuthCallbackUrl
          self.pendingOAuthCallbackUrl = nil
          result(pending)
        case "requestNotificationPermission":
          // iOS 锁屏媒体由 WKWebView Media Session 管理，不申请推送通知权限
          result(nil)
        case "updatePlaybackNotification":
          guard let state = call.arguments as? [String: Any] else {
            return result(FlutterError(code: "invalid_payload", message: nil, details: nil))
          }
          // 只在开始播放或从系统中断后恢复播放时激活，不因周期上报反复抢占音频焦点
          let playing = state["playing"] as? Bool == true
          if !playing {
            self.audioSessionInterrupted = false
            self.reportedPlaying = false
          } else if !self.reportedPlaying && !self.audioSessionInterrupted {
            let session = AVAudioSession.sharedInstance()
            if session.category != .playback || session.mode != .default {
              try session.setCategory(.playback, mode: .default)
            }
            try session.setActive(true)
            self.audioSessionActive = true
            self.reportedPlaying = true
          }
          result(nil)
        case "clearPlaybackNotification":
          self.reportedPlaying = false
          self.audioSessionInterrupted = false
          if self.audioSessionActive {
            try AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
            self.audioSessionActive = false
          }
          result(nil)
        case "openExternal":
          guard let arguments = call.arguments as? [String: Any],
                let raw = arguments["url"] as? String,
                let url = URL(string: raw), url.scheme?.lowercased() == "https",
                url.host != nil, url.user == nil, url.password == nil else {
            return result(FlutterError(code: "invalid_url", message: nil, details: nil))
          }
          UIApplication.shared.open(url, options: [:]) { opened in result(opened) }
        default:
          result(FlutterMethodNotImplemented)
        }
      } catch {
        result(FlutterError(code: "audio_session_unavailable", message: nil, details: nil))
      }
    }
  }
}
