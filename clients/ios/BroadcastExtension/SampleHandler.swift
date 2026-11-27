#if canImport(ReplayKit) && os(iOS)
import ReplayKit
import SlotIntelIOS

/// Broadcast Upload Extension entry point delegating directly to SlotIntelIOS's ReplayKitBroadcastHandler.
final class SampleHandler: ReplayKitBroadcastHandler {}
#endif
