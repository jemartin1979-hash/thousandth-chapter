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
    private let storePurchasesEnabled = false
    private let ids = TTCCatalog.ids
    private var updates: Task<Void, Never>?
    @MainActor private var purchasing = false

    override func load() {
        guard storePurchasesEnabled else { return }
        updates = Task { [weak self] in
            for await result in StoreKit.Transaction.updates {
                guard case .verified(let transaction) = result,
                      self?.ids.contains(transaction.productID) == true else { continue }
                self?.notifyListeners("purchaseUpdated", data: [:], retainUntilConsumed: true)
            }
        }
    }
    deinit { updates?.cancel() }

    @objc func products(_ call: CAPPluginCall) {
        Task {
            do {
                var prices: [String:String] = [:]
                for product in try await TTCCatalog.products() {
                    prices[product.id] = product.displayPrice
                }
                call.resolve(["prices":prices])
            } catch { call.reject("App Store unavailable") }
        }
    }

    @objc func purchase(_ call: CAPPluginCall) {
        guard storePurchasesEnabled else { call.reject("Purchases are disabled in this beta"); return }
        Task { @MainActor in
            guard !purchasing, let id = call.getString("productId"), ids.contains(id),
                  let token = UUID(uuidString: call.getString("accountToken") ?? "") else {
                call.reject("Invalid selection"); return
            }
            purchasing = true
            defer { purchasing = false }
            do {
                guard let price = call.getString("price"),
                      let product = try await Product.products(for: [id]).first else {
                    call.reject("Refresh pricing"); return
                }
                switch try await TTCCatalog.purchase(product, expectedID: id, price: price, account: token) {
                case .success(.verified(let t)): call.resolve(["receipts":[TTCCatalog.receipt(t)]])
                case .pending: call.resolve(["pending":true])
                case .userCancelled: call.resolve(["cancelled":true])
                default: call.reject("Unverified purchase")
                }
            } catch TTCCatalog.CatalogError.changed { call.reject("Refresh pricing") }
            catch { call.reject("Purchase unavailable") }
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
                        found[t.id] = TTCCatalog.receipt(t)
                    }
                }
            }
            // Silent startup recovery never prompts the user to sign in to the App Store.
            for await result in StoreKit.Transaction.unfinished {
                if case .verified(let t) = result, ids.contains(t.productID) {
                    found[t.id] = TTCCatalog.receipt(t)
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
