import Foundation
import XCTest
import StoreKit
import StoreKitTest
@testable import TTCStoreKit

final class CatalogTests: XCTestCase {
    // SKTestSession is shared. Keep the three purchase scenarios in a single serial test.
    @MainActor
    func testLocalPurchasesAndRestores() async throws {
        guard Bundle.main.bundleIdentifier == "com.thethousandthchapter.localstoretests" else {
            return XCTFail("Local StoreKit requires the simulator app host")
        }
        let url = try XCTUnwrap(Bundle.main.url(forResource: "Premium", withExtension: "storekit"))
        let session = try SKTestSession(contentsOf: url)
        session.resetToDefaultState()
        session.clearTransactions()
        session.disableDialogs = true
        session.storefront = "USA"
        defer { session.clearTransactions(); session.resetToDefaultState() }

        let products = try await TTCCatalog.products()
        guard Set(products.map(\.id)) == Set(TTCCatalog.ids) else {
            return XCTFail("The isolated StoreKit catalog did not load all three expected products")
        }
        let cents = [TTCCatalog.monthly: 399, TTCCatalog.annual: 3999, TTCCatalog.lifetime: 9999]
        let account = UUID()
        for product in products {
            session.clearTransactions()
            let expected = try XCTUnwrap(cents[product.id])
            XCTAssertEqual(product.price * 100, Decimal(expected))
            do {
                _ = try await TTCCatalog.purchase(product, expectedID: product.id, price: "stale", account: account)
                XCTFail("A changed price must require a fresh selection")
            } catch TTCCatalog.CatalogError.changed {}
            XCTAssertTrue(session.allTransactions().isEmpty)
            let result = try await TTCCatalog.purchase(product, expectedID: product.id,
                                                       price: product.displayPrice, account: account)
            guard case .success(.verified(let transaction)) = result else {
                XCTFail("Local StoreKit purchase did not verify for \(product.id)")
                continue
            }
            XCTAssertEqual(transaction.environment, .xcode)
            XCTAssertEqual(transaction.appAccountToken, account)
            XCTAssertEqual(TTCCatalog.receipt(transaction), ["store":"app-store",
                "productId":product.id, "token":String(transaction.id)])
            XCTAssertEqual(transaction.expirationDate == nil, product.id == TTCCatalog.lifetime)
            await transaction.finish()
            var restored = false
            for await item in StoreKit.Transaction.currentEntitlements {
                if case .verified(let current) = item, current.id == transaction.id { restored = true }
            }
            XCTAssertTrue(restored, "Expected finished purchase to remain restorable")
            print("Local StoreKit checked price, purchase and restore for \(product.id)")
        }
    }
}
