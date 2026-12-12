import Capacitor
import StoreKit
import UIKit

final class TTCBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(TTCBilling())
    }
}

@objc(TTCBilling)
final class TTCBilling: CAPPlugin, CAPBridgedPlugin {
    let identifier = "TTCBilling"
    let jsName = "TTCBilling"
    let pluginMethods: [CAPPluginMethod] = ["products","purchase","restore","finish","manage"].compactMap {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    private let ids = ["ttc.premium.monthly","ttc.premium.annual","ttc.premium.lifetime"]
    private var updates: Task<Void, Never>?
    @MainActor private var purchasing = false

    override func load() {
        updates = Task { [weak self] in
            for await result in StoreKit.Transaction.updates {
                guard case .verified(let transaction) = result,
                      self?.ids.contains(transaction.productID) == true else { continue }
                self?.notifyListeners("purchaseUpdated", data: [:], retainUntilConsumed: true)
            }
        }
    }
    deinit { updates?.cancel() }

    private func allowed(_ product: Product) -> Bool {
        if product.id == ids[2] { return product.type == .nonConsumable }
        guard product.type == .autoRenewable, let period = product.subscription?.subscriptionPeriod,
              period.value == 1 else { return false }
        return (product.id == ids[0] && period.unit == .month) ||
               (product.id == ids[1] && period.unit == .year)
    }

    private func receipt(_ t: StoreKit.Transaction) -> [String:String] {
        ["store":"app-store", "productId":t.productID, "token":String(t.id)]
    }

    @objc func products(_ call: CAPPluginCall) {
        Task {
            do {
                var prices: [String:String] = [:]
                for product in try await Product.products(for: ids) where allowed(product) {
                    prices[product.id] = product.displayPrice
                }
                call.resolve(["prices":prices])
            } catch { call.reject("App Store unavailable") }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard !purchasing, let id = call.getString("productId"), ids.contains(id),
                  let token = UUID(uuidString: call.getString("accountToken") ?? "") else {
                call.reject("Invalid selection"); return
            }
            purchasing = true
            defer { purchasing = false }
            do {
                guard let product = try await Product.products(for: [id]).first,
                      allowed(product), product.id == id, product.displayPrice == call.getString("price") else {
                    call.reject("Refresh pricing"); return
                }
                switch try await product.purchase(options: [.appAccountToken(token)]) {
                case .success(.verified(let t)): call.resolve(["receipts":[receipt(t)]])
                case .pending: call.resolve(["pending":true])
                case .userCancelled: call.resolve(["cancelled":true])
                default: call.reject("Unverified purchase")
                }
            } catch { call.reject("Purchase unavailable") }
        }
    }

    @objc func restore(_ call: CAPPluginCall) {
        Task {
            let interactive = call.getBool("interactive") == true
            var found: [UInt64:[String:String]] = [:]
            if interactive {
                do { try await AppStore.sync() }
                catch { call.reject("Cannot sync purchases"); return }
                for await result in StoreKit.Transaction.currentEntitlements {
                    if case .verified(let t) = result, ids.contains(t.productID) {
                        found[t.id] = receipt(t)
                    }
                }
            }
            // Silent startup recovery never prompts the user to sign in to the App Store.
            for await result in StoreKit.Transaction.unfinished {
                if case .verified(let t) = result, ids.contains(t.productID) {
                    found[t.id] = receipt(t)
                }
            }
            call.resolve(["receipts":Array(found.values)])
        }
    }

    @objc func finish(_ call: CAPPluginCall) {
        guard let id = call.getString("token") else { call.reject("Missing transaction"); return }
        Task {
            for await result in StoreKit.Transaction.unfinished {
                if case .verified(let t) = result, String(t.id) == id, ids.contains(t.productID) {
                    await t.finish()
                    break
                }
            }
            call.resolve()
        }
    }

    @objc func manage(_ call: CAPPluginCall) {
        Task { @MainActor in
            guard let scene = bridge?.viewController?.view.window?.windowScene else {
                call.reject("Missing store window"); return
            }
            do { try await AppStore.showManageSubscriptions(in: scene); call.resolve() }
            catch { call.reject("Cannot open subscriptions") }
        }
    }
}
