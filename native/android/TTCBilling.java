package com.thousandthchapter.library;

import android.content.Intent;
import android.net.Uri;
import com.android.billingclient.api.*;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.function.Consumer;

@CapacitorPlugin(name="TTCBilling")
public final class TTCBilling extends Plugin implements PurchasesUpdatedListener {
    private static final String SUBS = BillingClient.ProductType.SUBS;
    private static final String INAPP = BillingClient.ProductType.INAPP;
    private static final List<String> PLANS = Arrays.asList("ttc.premium.monthly", "ttc.premium.annual");
    private static final String LIFETIME = "ttc.premium.lifetime";
    private static final boolean STORE_PURCHASES_ENABLED = false;
    private BillingClient client;
    private PluginCall checkout;
    private boolean connecting;

    private static boolean ok(BillingResult result) {
        return result.getResponseCode() == BillingClient.BillingResponseCode.OK;
    }

    private void connected(PluginCall call, Runnable action) {
        getActivity().runOnUiThread(() -> {
            if (client == null) client = BillingClient.newBuilder(getContext()).setListener(this)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .enableAutoServiceReconnection().build();
            if (client.isReady()) { action.run(); return; }
            if (connecting) { call.reject("Play connection in progress"); return; }
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                public void onBillingSetupFinished(BillingResult result) {
                    connecting = false;
                    if (ok(result)) action.run(); else call.reject("Play unavailable");
                }
                public void onBillingServiceDisconnected() { connecting = false; }
            });
        });
    }

    private void details(PluginCall call, String type, List<String> ids, Consumer<List<ProductDetails>> next) {
        List<QueryProductDetailsParams.Product> items = new ArrayList<>();
        for (String id : ids) items.add(QueryProductDetailsParams.Product.newBuilder()
            .setProductId(id).setProductType(type).build());
        client.queryProductDetailsAsync(QueryProductDetailsParams.newBuilder().setProductList(items).build(),
            (result, response) -> {
                if (!ok(result)) { call.reject("Products unavailable"); return; }
                next.accept(response.getProductDetailsList());
            });
    }

    // Only advertise and launch the matching regular recurring base plan.
    private ProductDetails.SubscriptionOfferDetails base(ProductDetails p) {
        if (p.getSubscriptionOfferDetails() == null) return null;
        String period = PLANS.get(0).equals(p.getProductId()) ? "P1M" : "P1Y";
        for (ProductDetails.SubscriptionOfferDetails offer : p.getSubscriptionOfferDetails()) {
            List<ProductDetails.PricingPhase> phases = offer.getPricingPhases().getPricingPhaseList();
            if (offer.getOfferId() == null && phases.size() == 1 &&
                phases.get(0).getRecurrenceMode() == ProductDetails.RecurrenceMode.INFINITE_RECURRING &&
                period.equals(phases.get(0).getBillingPeriod())) return offer;
        }
        return null;
    }

    private String price(ProductDetails p) {
        if (LIFETIME.equals(p.getProductId())) {
            ProductDetails.OneTimePurchaseOfferDetails offer = p.getOneTimePurchaseOfferDetails();
            return offer == null ? null : offer.getFormattedPrice();
        }
        ProductDetails.SubscriptionOfferDetails plan = base(p);
        return plan == null ? null : plan.getPricingPhases().getPricingPhaseList().get(0).getFormattedPrice();
    }

    @PluginMethod public void products(PluginCall call) {
        connected(call, () -> details(call, SUBS, PLANS, subscriptions ->
            details(call, INAPP, Collections.singletonList(LIFETIME), lifetime -> {
                JSObject prices = new JSObject();
                List<ProductDetails> all = new ArrayList<>(subscriptions);
                all.addAll(lifetime);
                for (ProductDetails p : all) if (price(p) != null) prices.put(p.getProductId(),price(p));
                call.resolve(new JSObject().put("prices",prices));
            })));
    }

    @PluginMethod public void purchase(PluginCall call) {
        if (!STORE_PURCHASES_ENABLED) { call.reject("Purchases are disabled in this beta"); return; }
        String id = call.getString("productId"), account = call.getString("accountToken");
        if ((!PLANS.contains(id) && !LIFETIME.equals(id)) || account == null || account.length() != 36) {
            call.reject("Invalid selection"); return;
        }
        String type = LIFETIME.equals(id) ? INAPP : SUBS;
        connected(call, () -> details(call,type,Collections.singletonList(id),items ->
            getActivity().runOnUiThread(() -> {
                if (checkout != null || items.size() != 1) { call.reject("Unavailable"); return; }
                ProductDetails p = items.get(0);
                if (!id.equals(p.getProductId()) || price(p) == null || !price(p).equals(call.getString("price"))) {
                    call.reject("Refresh pricing"); return;
                }
                BillingFlowParams.ProductDetailsParams.Builder chosen =
                    BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(p);
                if (SUBS.equals(type)) chosen.setOfferToken(base(p).getOfferToken());
                BillingFlowParams params = BillingFlowParams.newBuilder().setObfuscatedAccountId(account)
                    .setProductDetailsParamsList(Collections.singletonList(chosen.build())).build();
                checkout = call;
                BillingResult result = client.launchBillingFlow(getActivity(),params);
                if (!ok(result) && checkout != null) onPurchasesUpdated(result,null);
            })));
    }

    private JSObject purchases(List<Purchase> items, boolean unfinishedOnly) {
        JSArray receipts = new JSArray();
        boolean pending = false;
        for (Purchase p : items) {
            if (p.getPurchaseState() == Purchase.PurchaseState.PENDING) { pending = true; continue; }
            if (p.getPurchaseState() != Purchase.PurchaseState.PURCHASED ||
                (unfinishedOnly && p.isAcknowledged())) continue;
            for (String id : p.getProducts()) {
                if (PLANS.contains(id) || LIFETIME.equals(id)) receipts.put(new JSObject()
                    .put("store","google-play").put("productId",id).put("token",p.getPurchaseToken()));
            }
        }
        return new JSObject().put("receipts",receipts).put("pending",pending);
    }

    @Override public void onPurchasesUpdated(BillingResult result, List<Purchase> items) {
        PluginCall call = checkout;
        checkout = null;
        if (call == null) { notifyListeners("purchaseUpdated",new JSObject()); return; }
        if (ok(result) && items != null) call.resolve(purchases(items,false));
        else if (result.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED)
            call.resolve(new JSObject().put("cancelled",true));
        else call.reject("Check existing purchases");
    }

    private void query(PluginCall call, String type, Consumer<List<Purchase>> next) {
        client.queryPurchasesAsync(QueryPurchasesParams.newBuilder().setProductType(type).build(),
            (result, items) -> {
                if (!ok(result)) { call.reject("Cannot retrieve purchases"); return; }
                next.accept(items);
            });
    }

    @PluginMethod public void restore(PluginCall call) {
        connected(call, () -> query(call,SUBS,subs -> query(call,INAPP,products -> {
            List<Purchase> all = new ArrayList<>(subs);
            all.addAll(products);
            call.resolve(purchases(all, !call.getBoolean("interactive",false)));
        })));
    }

    @PluginMethod public void manage(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW,
                Uri.parse("https://play.google.com/store/account/subscriptions")));
            call.resolve();
        } catch (RuntimeException error) { call.reject("Cannot open Google Play"); }
    }

    @Override protected void handleOnDestroy() {
        if (client != null) client.endConnection();
        client = null;
        checkout = null;
        super.handleOnDestroy();
    }
}
