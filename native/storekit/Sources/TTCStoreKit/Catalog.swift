import Foundation
import StoreKit

enum TTCCatalog {
    static let monthly = "ttc.premium.monthly"
    static let annual = "ttc.premium.annual"
    static let lifetime = "ttc.premium.lifetime"
    static let ids = [monthly, annual, lifetime]

    static func allowed(_ product: Product) -> Bool {
        if product.id == lifetime { return product.type == .nonConsumable }
        guard product.type == .autoRenewable, let period = product.subscription?.subscriptionPeriod,
              period.value == 1 else { return false }
        return (product.id == monthly && period.unit == .month) ||
               (product.id == annual && period.unit == .year)
    }

    static func products() async throws -> [Product] {
        try await Product.products(for: ids).filter(allowed)
    }

    static func purchase(_ product: Product, expectedID: String, price: String,
                         account: UUID) async throws -> Product.PurchaseResult {
        guard product.id == expectedID, allowed(product), product.displayPrice == price else {
            throw CatalogError.changed
        }
        return try await product.purchase(options: [.appAccountToken(account)])
    }

    static func receipt(_ transaction: StoreKit.Transaction) -> [String:String] {
        ["store":"app-store", "productId":transaction.productID, "token":String(transaction.id)]
    }

    enum CatalogError: Error { case changed }
}
