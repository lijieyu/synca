import SwiftUI
import StoreKit
#if os(iOS)
import SafariServices
#else
import WebKit
#endif

struct AccessCenterView: View {
    var embedded = false
    private var showsInlineStorage: Bool { !embedded }
    private var isUpgradePresentation: Bool {
        guard let status = accessManager.status else { return false }
        return status.unlimitedSource != "lifetime" && status.unlimitedSource != "subscription"
    }
    @EnvironmentObject private var accessManager: AccessManager
    @EnvironmentObject private var purchaseManager: PurchaseManager
    @Environment(\.dismiss) private var dismiss
    @State private var legalDocument: LegalDocument?
    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @State private var toastDismissTask: Task<Void, Never>?
    @State private var contentHeight: CGFloat = 0
    @ScaledMetric(relativeTo: .subheadline) private var purchaseTitleSize = 15
    @ScaledMetric(relativeTo: .headline) private var purchasePriceSize = 18
    @ScaledMetric(relativeTo: .title) private var lifetimePriceSize = 28
    @ScaledMetric(relativeTo: .caption) private var purchaseSubtitleSize = 12
    @ScaledMetric(relativeTo: .headline) private var offerCodeSize = 18

    private enum Layout {
        static let pagePadding: CGFloat = 20
        static let upgradeInset: CGFloat = 32
        static let sectionSpacing: CGFloat = 16
        static let navigationHeight: CGFloat = 64
        static let minimumHeight: CGFloat = 320
        static let macWidth: CGFloat = 480
    }

    var body: some View {
        presentationContent
            .task {
                await accessManager.refresh()
                guard !Task.isCancelled else { return }
                await purchaseManager.loadProducts()
            }
            .onDisappear {
                toastDismissTask?.cancel()
                purchaseManager.clearToast()
                accessManager.clearUpgradeHighlight()
            }
        .onPreferenceChange(AccessContentHeightKey.self) { height in
            if abs(contentHeight - height) > 1 { contentHeight = height }
        }
        .overlay { purchaseToastOverlay }
        .sheet(item: $legalDocument) { document in
            LegalDocumentSheet(document: document).syncaPreferences()
        }
        .onChange(of: purchaseManager.activeToast) { toast in
            toastDismissTask?.cancel()
            guard toast != nil else { return }
            toastDismissTask = Task { @MainActor in
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                guard !Task.isCancelled else { return }
                withAnimation(.spring(response: 0.28, dampingFraction: 0.86)) {
                    purchaseManager.clearToast()
                }
            }
        }
    }

    @ViewBuilder
    private var presentationContent: some View {
        if embedded {
            contentContainer
        } else {
            #if os(macOS)
            VStack(spacing: 0) {
                MacSheetHeader(title: "access.center_title")
                Divider()
                contentContainer
            }
            .frame(width: Layout.macWidth, height: preferredMacHeight + Layout.navigationHeight)
            #else
            Group {
                if isUpgradePresentation {
                    contentContainer
                        .overlay(alignment: .topTrailing) {
                            closeButton
                                .buttonStyle(.plain)
                                .foregroundStyle(.secondary)
                                .frame(width: 44, height: 44)
                                .background(Color.secondary.opacity(0.12), in: Circle().inset(by: 6))
                                .padding(10)
                        }
                        .presentationDragIndicator(.visible)
                } else {
                    NavigationStack {
                        contentContainer
                            .navigationTitle(String(syncaLocalized: "access.center_title", bundle: .main))
                            .navigationBarTitleDisplayMode(.inline)
                            .toolbar { ToolbarItem(placement: .confirmationAction) { closeButton } }
                    }
                }
            }
            .presentationDetents(sheetDetents)
            .modifier(AccessSheetBackground())
            #endif
        }
    }

    @ViewBuilder
    private func content(for status: AccessStatus) -> some View {
        if status.unlimitedSource == "lifetime" {
            lifetimeCurrentCard(status)
        } else if status.unlimitedSource == "subscription" {
            subscriptionCurrentCard(status)
        } else {
            #if os(iOS)
            upgradePresentation(status)
            #else
            currentFreeCard(status)
            unlockUnlimitedCard(status)
            #endif
        }
    }

    @ViewBuilder
    private var contentContainer: some View {
        if let status = accessManager.status {
            if embedded {
                planContent(status)
            } else {
                ScrollView { planContent(status).padding(Layout.pagePadding) }
            }

        } else if accessManager.isLoading {
            ProgressView("message_list.loading")
                .frame(maxWidth: .infinity, minHeight: 260)
                .padding(20)
        } else {
            VStack(spacing: 12) {
                Label("access.status_load_failed", systemImage: "exclamationmark.icloud")
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Text("access.status_load_failed_detail")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                Button("common.retry") {
                    Task { await accessManager.refresh() }
                }
                .buttonStyle(.borderedProminent)
                .controlSize(.large)
            }
            .multilineTextAlignment(.center)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, minHeight: 260)
            .padding(20)
        }
    }

    private func planContent(_ status: AccessStatus) -> some View {
        VStack(alignment: .leading, spacing: Layout.sectionSpacing) {
            content(for: status)
        }
        .background {
            GeometryReader { geometry in
                Color.clear.preference(key: AccessContentHeightKey.self, value: geometry.size.height)
            }
        }
    }

    #if os(iOS)
    private var closeButton: some View {
        Button { dismiss() } label: {
            Image(systemName: "xmark").font(.body.weight(.medium))
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
        }
        .accessibilityLabel(Text("common.close")).accessibilityIdentifier("upgrade-close")
    }

    private var upgradeColor: Color { Color("AccentColor") }

    private func upgradePresentation(_ status: AccessStatus) -> some View {
        VStack(spacing: 0) {
            Image("LoginLogo").resizable().scaledToFit()
                .frame(width: 60, height: 60).accessibilityHidden(true)
            (Text(verbatim: "Synca ") + Text(verbatim: "Pro").foregroundColor(upgradeColor))
                .font(.title.bold()).accessibilityAddTraits(.isHeader)
                .padding(.top, 9)
            Text(status.isTrial
                 ? String(format: String(syncaLocalized: "access.status_trial"), status.daysLeft ?? 0)
                 : String(syncaLocalized: "upgrade.current_free"))
                .font(.footnote).foregroundStyle(.secondary).padding(.top, 4)

            VStack(spacing: 0) {
                upgradeBenefit("infinity", "upgrade.records_title", "upgrade.records_detail")
                upgradeBenefit("arrow.up.doc", "upgrade.files_title", "upgrade.files_detail")
                upgradeBenefit("externaldrive", "upgrade.storage_title", "upgrade.storage_detail")
                upgradeBenefit("sparkles", "upgrade.ai_title", "upgrade.ai_detail")
                upgradeBenefit("calendar.badge.clock", "agenda.smart", "upgrade.deadline_detail")
            }.padding(.top, 16)
            Divider().padding(.top, 12)
            upgradePurchaseArea
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 18) { upgradeFooter }.fixedSize(horizontal: true, vertical: false)
                VStack(spacing: 0) { upgradeFooter }
            }.padding(.top, 5)
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: Layout.macWidth)
        .padding(.horizontal, Layout.upgradeInset - Layout.pagePadding)
        .padding(.top, embedded ? 0 : Layout.upgradeInset - Layout.pagePadding)
        .frame(maxWidth: .infinity)
    }

    @ViewBuilder private var upgradeFooter: some View {
        restoreInlineButton(alignment: .center, color: .secondary.opacity(0.9), minimumHitHeight: 44)
            .disabled(purchaseManager.purchasingProductID != nil)
        upgradeLegalLinks
    }

    private func upgradeBenefit(_ icon: String, _ title: LocalizedStringKey, _ detail: LocalizedStringKey) -> some View {
        HStack(spacing: 11) {
            Image(systemName: icon).font(.system(size: 18))
                .foregroundStyle(upgradeColor).frame(width: 20).accessibilityHidden(true)
            upgradePair(title: Text(title).font(.subheadline),
                        detail: Text(detail).font(.footnote).foregroundStyle(.secondary))
        }
        .padding(.vertical, 5).frame(minHeight: 46)
        .accessibilityElement(children: .combine)
    }

    private func upgradePair<Title: View, Detail: View>(title: Title, detail: Detail) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 0) {
                title.fixedSize()
                Spacer(minLength: 10)
                detail.fixedSize()
            }
            VStack(alignment: .leading, spacing: 4) { title; detail }
                .frame(maxWidth: .infinity, alignment: .leading)
        }.multilineTextAlignment(.leading)
    }

    private var upgradePurchaseArea: some View {
        let loading = purchaseManager.isLoadingProducts
        let available = purchaseManager.lifetimeProduct != nil
        let busy = purchaseManager.purchasingProductID != nil || purchaseManager.isRestoring
        return VStack(spacing: 0) {
            Group {
                if let price = purchaseManager.lifetimeProduct?.displayPrice {
                    upgradePair(
                        title: Text("access.buyout_label").font(.callout.weight(.medium)),
                        detail: Text(price).font(.system(size: lifetimePriceSize, weight: .semibold))
                            .accessibilityIdentifier("upgrade-price")
                    )
                } else if loading {
                    ProgressView("message_list.loading")
                } else {
                    Text("access.purchase_fetch_failed").font(.subheadline).foregroundStyle(.secondary)
                }
            }.padding(.vertical, 10).frame(maxWidth: .infinity, minHeight: 66)
            Button {
                Task {
                    if available { _ = await purchaseManager.purchase(.lifetime) }
                    else { await purchaseManager.loadProducts() }
                }
            } label: {
                HStack(spacing: 8) {
                    if purchaseManager.purchasingProductID != nil { ProgressView().tint(Color.syncaOnAccent) }
                    Text(available ? "upgrade.purchase" : loading ? "message_list.loading" : "common.retry")
                        .font(.body.weight(.semibold))
                }
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, minHeight: 50)
                .foregroundStyle(Color.syncaOnAccent)
                .background(upgradeColor, in: Capsule())
                .contentShape(Capsule())
            }.buttonStyle(.plain).disabled(loading || busy)
                .opacity(loading || busy ? 0.55 : 1)
                .accessibilityIdentifier("upgrade-primary")
        }
    }

    @ViewBuilder private var upgradeLegalLinks: some View {
        legalLinkButton(titleKey: "access.privacy_policy_link_title", url: AppLinks.privacyPolicyURL, minimumHitHeight: 44)
        legalLinkButton(titleKey: "access.terms_link_title", url: AppLinks.termsOfUseURL, minimumHitHeight: 44)
    }
    #endif

    private func currentFreeCard(_ status: AccessStatus) -> some View {
        AccessModuleCard(style: .neutral) {
            VStack(alignment: .leading, spacing: 14) {
                HStack {
                    Text("access.current_plan_title").font(.subheadline).foregroundStyle(.secondary)
                    Spacer(minLength: 8)
                    planBadge("access.free_title", pro: false)
                }

                benefitRow(systemImage: "calendar.badge.clock", text: "access.free_daily_rule")
                benefitRow(systemImage: "photo", text: "storage.free_types")
                benefitRow(systemImage: "externaldrive", text: "storage.free_benefits")

                if showsInlineStorage { storageUsage(status) }
            }
        }
    }

    private func unlockUnlimitedCard(_ status: AccessStatus) -> some View {
        AccessModuleCard(style: .accent) {
            VStack(alignment: .leading, spacing: 16) {
                adaptiveRow {
                    Text("access.pro_name", bundle: .main).font(.headline)
                }

                VStack(alignment: .leading, spacing: 8) {
                    benefitRow(systemImage: "infinity", text: "access.unlock_benefit_unlimited")
                    benefitRow(systemImage: "doc", text: "storage.paid_files")
                    benefitRow(systemImage: "externaldrive", text: "storage.paid_capacity")
                    benefitRow(systemImage: "sparkles", text: "access.unlock_benefit_ai")
                }


                VStack(spacing: 10) {
                    if purchaseManager.isLoadingProducts {
                        ProgressView("message_list.loading")
                    } else if purchaseManager.lifetimeProduct == nil {
                        Text("access.purchase_fetch_failed").font(.subheadline).foregroundStyle(.secondary)
                        Button("common.retry") { Task { await purchaseManager.loadProducts() } }
                            .buttonStyle(.bordered)
                    } else {
                        lifetimePurchaseButton()
                    }
                }

                restoreInlineButton().frame(maxWidth: .infinity, alignment: .trailing)
                legalLinksSection
            }
        }
    }

    private func subscriptionCurrentCard(_ status: AccessStatus) -> some View {
        paidBenefitsCard(status)
    }

    private func lifetimeCurrentCard(_ status: AccessStatus) -> some View {
        paidBenefitsCard(status)
    }

    private func paidBenefitsCard(_ status: AccessStatus) -> some View {
        AccessModuleCard(style: .neutral) {
            VStack(alignment: .leading, spacing: 16) {
                adaptiveRow {
                    Text("access.pro_name").font(.title3.weight(.semibold))
                    if !dynamicTypeSize.isAccessibilitySize { Spacer() }
                    Text("access.activated").font(.subheadline).foregroundStyle(.secondary)
                }
                currentPlanBenefits
                if showsInlineStorage { storageUsage(status) }
            }
        }
    }

    @ViewBuilder
    private func lifetimeUpgradeSection(_ status: AccessStatus) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Divider()

            Text("access.lifetime_upgrade_title", bundle: .main)
                .font(.headline)

            if let offer = status.lifetimeUpgradeOffer, offer.isCodeAvailable {
                lifetimeOfferCodeBlock(offer)
                discountedLifetimeButton(offer)
            } else {
                standardLifetimeUpgradeButton
            }
        }
    }

    private func subscriptionPurchaseButton(_ productID: SyncaProductID) -> some View {
        let product = product(for: productID)
        let isEligibleForIntro = purchaseManager.isIntroOfferEligible(for: productID)
        let currentProductID = purchaseManager.purchasingProductID
        let isBusy = currentProductID != nil

        return Button {
            Task {
                _ = await purchaseManager.purchase(productID)
            }
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                adaptiveRow {
                    Text(fallbackProductName(for: productID))
                        .font(planOptionTitleFont)
                        .fixedSize(horizontal: false, vertical: true)
                        .minimumScaleFactor(0.92)
                        .allowsTightening(true)
                        .layoutPriority(1)

                    if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 12) }

                    if let product {
                        HStack(spacing: 6) {
                            Text(product.displayPrice)
                                .font(planOptionPriceFont)
                                .lineLimit(1)
                                .fixedSize(horizontal: false, vertical: true)
                                .minimumScaleFactor(0.8)

                            if currentProductID == productID.rawValue {
                                ProgressView()
                                    .controlSize(.small)
                            }
                        }
                    }
                }

                Text(subscriptionSubtitle(for: productID, product: product, isEligibleForIntro: isEligibleForIntro))
                    .font(planOptionSubtitleFont)
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(PlanActionButtonStyle())
        .planPurchaseInteractivity(isInteractionEnabled: !isBusy && product != nil && !purchaseManager.isLoadingProducts, isBusy: isBusy)
    }

    private func lifetimePurchaseButton() -> some View {
        let currentProductID = purchaseManager.purchasingProductID
        let isBusy = currentProductID != nil

        return Button {
            Task {
                _ = await purchaseManager.purchase(.lifetime)
            }
        } label: {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                if currentProductID == SyncaProductID.lifetime.rawValue {
                    ProgressView().controlSize(.small)
                } else if let price = purchaseManager.lifetimeProduct?.displayPrice {
                    Text(price)
                        .font(.system(size: lifetimePriceSize, weight: .bold))
                        .fixedSize(horizontal: false, vertical: true)
                } else {
                    Text("access.purchase_unavailable_short")
                        .font(.subheadline)
                }
                Text("access.buyout_label")
                    .font(.subheadline)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(PlanActionButtonStyle())
        .planPurchaseInteractivity(isInteractionEnabled: !isBusy && purchaseManager.lifetimeProduct != nil && !purchaseManager.isLoadingProducts, isBusy: isBusy)
    }

    private var standardLifetimeUpgradeButton: some View {
        let isBusy = purchaseManager.purchasingProductID != nil

        return Button {
            Task {
                _ = await purchaseManager.purchase(.lifetime)
            }
        } label: {
            VStack(alignment: .leading, spacing: 10) {
                adaptiveRow {
                    Text(currentLifetimeName)
                        .font(planOptionTitleFont)
                        .fixedSize(horizontal: false, vertical: true)
                        .minimumScaleFactor(0.92)
                        .allowsTightening(true)
                        .layoutPriority(1)
                    if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 12) }
                    if purchaseManager.purchasingProductID == SyncaProductID.lifetime.rawValue {
                        ProgressView()
                            .controlSize(.small)
                    } else if let price = purchaseManager.lifetimeProduct?.displayPrice {
                        Text(price)
                            .font(planOptionPriceFont)
                            .lineLimit(1)
                            .fixedSize(horizontal: false, vertical: true)
                            .minimumScaleFactor(0.8)
                    }
                }
                Text("access.option_lifetime_subtitle", bundle: .main)
                    .font(planOptionSubtitleFont)
                    .foregroundStyle(.white)
                    .fixedSize(horizontal: false, vertical: true)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(PlanActionButtonStyle())
        .planPurchaseInteractivity(isInteractionEnabled: !isBusy && purchaseManager.lifetimeProduct != nil && !purchaseManager.isLoadingProducts, isBusy: isBusy)
    }

    private func discountedLifetimeButton(_ offer: LifetimeUpgradeOffer) -> some View {
        let isBusy = purchaseManager.redeemingOfferKind != nil

        return Button {
            Task {
                _ = await purchaseManager.redeemLifetimeUpgradeOffer(offer)
            }
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                adaptiveRow {
                    Text(currentLifetimeName)
                        .font(planOptionTitleFont)
                        .fixedSize(horizontal: false, vertical: true)
                    if !dynamicTypeSize.isAccessibilitySize { Spacer() }
                    if purchaseManager.redeemingOfferKind == offer.kind {
                        ProgressView()
                            .controlSize(.small)
                    } else {
                        adaptiveRow {
                            if let original = purchaseManager.lifetimeProduct?.displayPrice {
                                Text(original)
                                    .font(.caption)
                                    .foregroundStyle(.white)
                                    .strikethrough(true, color: .white)
                            }
                            Text(offer.discountedPriceLabel)
                                .font(planOptionPriceFont)
                                .lineLimit(1)
                                .fixedSize(horizontal: false, vertical: true)
                                .minimumScaleFactor(0.8)
                        }
                    }
                }

                Text("access.offer_code_redeem_hint", bundle: .main)
                    .font(.caption)
                    .foregroundStyle(.white)
                    .multilineTextAlignment(.leading)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(PlanActionButtonStyle())
        .planPurchaseInteractivity(isInteractionEnabled: !isBusy, isBusy: isBusy)
    }

    @ViewBuilder
    private func lifetimeOfferCodeBlock(_ offer: LifetimeUpgradeOffer) -> some View {
        if let code = offer.code, !code.isEmpty {
            let layout = dynamicTypeSize.isAccessibilitySize
                ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
                : AnyLayout(HStackLayout(alignment: .center, spacing: 16))
            layout {
                VStack(alignment: .leading, spacing: 6) {
                    Text("access.offer_code_label", bundle: .main)
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.secondary)
                    Text(code)
                        .font(.system(size: offerCodeSize, weight: .semibold, design: .monospaced))
                        .foregroundStyle(.primary)
                        .textSelection(.enabled)
                        .lineLimit(dynamicTypeSize.isAccessibilitySize ? nil : 1)
                        .fixedSize(horizontal: false, vertical: true)
                        .minimumScaleFactor(0.78)
                }

                if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 12) }

                Button {
                    purchaseManager.copyLifetimeOfferCode(code)
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "doc.on.doc")
                        Text(String(syncaLocalized: "access.copy_offer_code", bundle: .main))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(Color.black)
                    .padding(.horizontal, 14)
                    .padding(.vertical, 10)
                    .background(Color.white, in: Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(String(syncaLocalized: "access.copy_offer_code", bundle: .main))
            }
            .padding(.vertical, 2)
        }
    }

    private var planOptionTitleFont: Font {
        .system(size: purchaseTitleSize, weight: .semibold)
    }

    private var planOptionPriceFont: Font {
        .system(size: purchasePriceSize, weight: .bold)
    }

    private var planOptionSubtitleFont: Font {
        .system(size: purchaseSubtitleSize, weight: .regular)
    }

    private func restoreInlineButton(alignment: Alignment = .trailing, color: Color = .accentColor, minimumHitHeight: CGFloat = 0) -> some View {
        Button {
            Task { await purchaseManager.restorePurchases() }
        } label: {
            HStack(spacing: 6) {
                if purchaseManager.isRestoring {
                    Text("message_list.loading", bundle: .main)
                        .font(.footnote.weight(.semibold))
                    ProgressView()
                        .controlSize(.small)
                } else {
                    Text("access.restore_purchases", bundle: .main)
                        .font(.footnote.weight(.semibold))
                }
            }
            .frame(minWidth: 88, minHeight: minimumHitHeight, alignment: alignment)
            .contentShape(Rectangle())
            .animation(.easeOut(duration: 0.16), value: purchaseManager.isRestoring)
        }
        .buttonStyle(.plain)
        .foregroundStyle(color)
        .disabled(purchaseManager.isRestoring)
    }

    private func adaptiveRow<Content: View>(@ViewBuilder content: () -> Content) -> some View {
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 12))
        return layout { content() }
    }

    @ViewBuilder
    private func storageUsage(_ status: AccessStatus) -> some View {
        if let storage = status.storage {
            VStack(alignment: .leading, spacing: 8) {
                Divider().padding(.bottom, 4)
                adaptiveRow {
                    Text("storage.used")
                    if !dynamicTypeSize.isAccessibilitySize { Spacer(minLength: 8) }
                    Text("\(ByteCountFormatter.string(fromByteCount: storage.usedBytes, countStyle: .binary)) / \(ByteCountFormatter.string(fromByteCount: storage.limitBytes, countStyle: .binary))")
                        .monospacedDigit()
                }
                .font(.footnote)
                .foregroundStyle(.secondary)
                ProgressView(value: Double(min(max(0, storage.usedBytes), storage.limitBytes)), total: Double(max(1, storage.limitBytes)))
                    .accessibilityHidden(true)
                if storage.isNearlyFull {
                    Text(storage.usedBytes >= storage.limitBytes ? LocalizedStringKey("storage.at_limit") : LocalizedStringKey("storage.nearly_full"))
                        .font(.caption).foregroundStyle(.secondary)
                }
            }
            .accessibilityElement(children: .combine)
        }
    }

    private func benefitRow(systemImage: String, text: LocalizedStringKey) -> some View {
        HStack(alignment: .top, spacing: 10) {
            Image(systemName: systemImage)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(.secondary)
                .frame(width: 18, alignment: .center)
                .offset(y: benefitIconOffset(for: systemImage))
            Text(text)
                .font(.subheadline)
                .foregroundStyle(.primary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func benefitIconOffset(for systemImage: String) -> CGFloat {
        #if os(iOS)
        switch systemImage {
        case "infinity":
            return 3.6
        case "ipad.and.iphone":
            return 2.2
        case "sparkles.rectangle.stack":
            return 1.4
        default:
            return 1
        }
        #else
        switch systemImage {
        case "infinity":
            return 1.4
        default:
            return 0
        }
        #endif
    }

    private func detailRow(_ key: LocalizedStringKey, value: String) -> some View {
        HStack(spacing: 6) {
            Text(key)
                .font(.subheadline)
                .foregroundStyle(.secondary)
            Text(value)
                .font(.subheadline.weight(.medium))
        }
    }

    private func detailRow(_ key: LocalizedStringKey, value: String, compact: Bool) -> some View {
        adaptiveRow {
            Text(key)
                .font(compact ? .footnote : .subheadline)
                .foregroundStyle(.secondary)
            Text(value)
                .font(compact ? .footnote.weight(.medium) : .subheadline.weight(.medium))
                .foregroundStyle(.primary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func legalLinkButton(titleKey: LocalizedStringKey, url: URL, minimumHitHeight: CGFloat = 0) -> some View {
        Button {
            legalDocument = LegalDocument(url: url, title: titleKey)
        } label: {
            HStack(spacing: 6) {
                Text(titleKey)
                    .underline(minimumHitHeight == 0)
            }
            .font(.footnote)
            .foregroundStyle(Color.secondary.opacity(0.9))
            .frame(minHeight: minimumHitHeight)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func planBadge(_ title: LocalizedStringKey, pro: Bool) -> some View {
        Text(title)
            .font(.caption.weight(.semibold))
            .foregroundStyle(pro ? Color.accentColor : Color.secondary)
            .padding(.horizontal, 10)
            .padding(.vertical, 5)
            .background((pro ? Color.accentColor : Color.secondary).opacity(0.12), in: Capsule())
    }

    private var legalLinksSection: some View {
        adaptiveRow {
            legalLinkButton(titleKey: "access.privacy_policy_link_title", url: AppLinks.privacyPolicyURL)
            legalLinkButton(titleKey: "access.terms_link_title", url: AppLinks.termsOfUseURL)
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.top, 2)
    }

    private func product(for productID: SyncaProductID) -> Product? {
        switch productID {
        case .monthly:
            return purchaseManager.monthlyProduct
        case .yearly:
            return purchaseManager.yearlyProduct
        case .lifetime:
            return purchaseManager.lifetimeProduct
        }
    }

    private func currentSubscriptionName(_ status: AccessStatus) -> String {
        switch status.storeProductId {
        case SyncaProductID.monthly.rawValue:
            return String(syncaLocalized: "access.purchased_monthly", bundle: .main)
        case SyncaProductID.yearly.rawValue:
            return String(syncaLocalized: "access.purchased_yearly", bundle: .main)
        default:
            return String(syncaLocalized: "access.status_unlimited", bundle: .main)
        }
    }

    private func activeSubscriptionProductID(for status: AccessStatus) -> SyncaProductID? {
        switch status.storeProductId {
        case SyncaProductID.monthly.rawValue:
            return .monthly
        case SyncaProductID.yearly.rawValue:
            return .yearly
        default:
            return nil
        }
    }

    private var currentLifetimeName: String {
        String(syncaLocalized: "access.purchased_lifetime", bundle: .main)
    }

    private func fallbackProductName(for productID: SyncaProductID) -> String {
        switch productID {
        case .monthly:
            return String(syncaLocalized: "access.option_monthly_title", bundle: .main)
        case .yearly:
            return String(syncaLocalized: "access.option_yearly_title", bundle: .main)
        case .lifetime:
            return currentLifetimeName
        }
    }

    private func productSubtitle(for productID: SyncaProductID) -> String {
        switch productID {
        case .monthly:
            return String(syncaLocalized: "access.option_monthly_subtitle", bundle: .main)
        case .yearly:
            return String(syncaLocalized: "access.option_yearly_subtitle", bundle: .main)
        case .lifetime:
            return String(syncaLocalized: "access.option_lifetime_subtitle", bundle: .main)
        }
    }

    private func subscriptionComplianceDetail(for productID: SyncaProductID) -> String {
        let product = product(for: productID)
        let price = product?.displayPrice ?? String(syncaLocalized: "access.purchase_unavailable_short", bundle: .main)
        let period = localizedBillingPeriod(for: productID, product: product)
        return String(
            format: String(syncaLocalized: "access.subscription_info_format", bundle: .main),
            period,
            price
        )
    }

    private func localizedBillingPeriod(for productID: SyncaProductID, product: Product?) -> String {
        if let period = product?.subscription?.subscriptionPeriod {
            return localizedSubscriptionPeriod(period)
        }

        switch productID {
        case .monthly:
            return String(syncaLocalized: "access.billing_period_monthly", bundle: .main)
        case .yearly:
            return String(syncaLocalized: "access.billing_period_yearly", bundle: .main)
        case .lifetime:
            return String(syncaLocalized: "access.option_lifetime_title", bundle: .main)
        }
    }

    private func subscriptionSubtitle(for productID: SyncaProductID, product: Product?, isEligibleForIntro: Bool) -> String {
        guard
            isEligibleForIntro,
            let product,
            let introductoryOffer = product.subscription?.introductoryOffer
        else {
            return subscriptionRenewalDisclosure(for: productID, product: product)
        }

        return introductorySubtitle(for: productID, product: product, offer: introductoryOffer)
    }

    private func introductorySubtitle(
        for productID: SyncaProductID,
        product: Product,
        offer: Product.SubscriptionOffer
    ) -> String {
        let duration = localizedSubscriptionPeriod(offer.period)
        let renewalUnit = renewalUnitLabel(for: productID)

        switch offer.paymentMode {
        case .freeTrial:
            return String(
                format: String(syncaLocalized: "access.intro_free_trial_then_template", bundle: .main),
                duration,
                product.displayPrice,
                renewalUnit
            )
        case .payAsYouGo:
            return String(
                format: String(syncaLocalized: "access.intro_payg_then_template", bundle: .main),
                duration,
                product.displayPrice,
                renewalUnit
            )
        case .payUpFront:
            return String(
                format: String(syncaLocalized: "access.intro_payupfront_then_template", bundle: .main),
                duration,
                product.displayPrice,
                renewalUnit
            )
        default:
            return productSubtitle(for: productID)
        }
    }

    private func subscriptionRenewalDisclosure(for productID: SyncaProductID, product: Product?) -> String {
        let price = product?.displayPrice ?? String(syncaLocalized: "access.purchase_unavailable_short", bundle: .main)
        let renewalUnit = renewalUnitLabel(for: productID)
        return String(
            format: String(syncaLocalized: "access.subscription_renews_template", bundle: .main),
            price,
            renewalUnit
        )
    }

    private func renewalUnitLabel(for productID: SyncaProductID) -> String {
        switch productID {
        case .monthly: return String(syncaLocalized: "access.period.month")
        case .yearly: return String(syncaLocalized: "access.period.year")
        case .lifetime: return ""
        }
    }

    private func localizedSubscriptionPeriod(_ period: Product.SubscriptionPeriod) -> String {
        let key: String
        switch period.unit {
        case .day: key = period.value == 1 ? "access.duration.day" : "access.duration.days"
        case .week: key = period.value == 1 ? "access.duration.week" : "access.duration.weeks"
        case .month: key = period.value == 1 ? "access.duration.month" : "access.duration.months"
        case .year: key = period.value == 1 ? "access.duration.year" : "access.duration.years"
        @unknown default: return "\(period.value)"
        }
        return String(format: AppLocalization.string(key), locale: AppLocalization.locale, period.value)
    }

    #if os(macOS)
    private var preferredMacHeight: CGFloat {
        let availableHeight = (NSScreen.main?.visibleFrame.height ?? 900) - 100
        // macOS adds the sheet toolbar outside the measured scroll content.
        return min(max(contentHeight, Layout.minimumHeight), min(740, availableHeight))
    }
    #else
    private var sheetDetents: Set<PresentationDetent> {
        if isUpgradePresentation && !dynamicTypeSize.isAccessibilitySize {
            let height = contentHeight > 0 ? contentHeight + Layout.pagePadding * 2 : 570
            return [.height(height)]
        }
        guard accessManager.status?.unlimitedSource == "lifetime", !dynamicTypeSize.isAccessibilitySize else {
            return [.large]
        }
        let height = max(Layout.minimumHeight, contentHeight + Layout.navigationHeight)
        return [.height(height), .large]
    }
    #endif

    private func formatDate(_ isoString: String, includeTime: Bool = false) -> String {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let fallbackFormatter = ISO8601DateFormatter()
        fallbackFormatter.formatOptions = [.withInternetDateTime]
        let date = formatter.date(from: isoString) ?? fallbackFormatter.date(from: isoString)
        guard let date else { return isoString }

        let output = DateFormatter()
        output.locale = AppLocalization.locale
        output.setLocalizedDateFormatFromTemplate(includeTime ? "yMMMdjm" : "yMMMd")
        return output.string(from: date)
    }

    private func shouldShowTimeForPurchaseDetails(_ status: AccessStatus) -> Bool {
        guard
            let purchaseDateString = status.purchaseDate,
            let renewalDateString = status.subscriptionExpiresAt,
            let purchaseDate = parseISODate(purchaseDateString),
            let renewalDate = parseISODate(renewalDateString)
        else {
            return false
        }

        let calendar = Calendar.current
        if calendar.isDate(purchaseDate, inSameDayAs: renewalDate) {
            return true
        }

        guard let dayDelta = calendar.dateComponents([.day], from: calendar.startOfDay(for: purchaseDate), to: calendar.startOfDay(for: renewalDate)).day else {
            return false
        }
        return abs(dayDelta) == 1
    }

    private func parseISODate(_ isoString: String) -> Date? {
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let fallbackFormatter = ISO8601DateFormatter()
        fallbackFormatter.formatOptions = [.withInternetDateTime]
        return formatter.date(from: isoString) ?? fallbackFormatter.date(from: isoString)
    }

    private var currentPlanBenefits: some View {
        VStack(alignment: .leading, spacing: 10) {
            benefitRow(systemImage: "infinity", text: "access.unlock_benefit_unlimited")
            benefitRow(systemImage: "doc", text: "storage.paid_files")
            benefitRow(systemImage: "externaldrive", text: "storage.paid_capacity")
            benefitRow(systemImage: "sparkles", text: "access.unlock_benefit_ai")

        }
    }

    @ViewBuilder
    private var purchaseToastOverlay: some View {
        if let toast = purchaseManager.activeToast {
            HStack(spacing: 8) {
                Image(systemName: toast.tone == .error ? "xmark.circle.fill" : "checkmark.circle.fill")
                Text(toast.message)
                    .lineLimit(3)
                    .multilineTextAlignment(.center)
            }
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(toastForegroundColor(for: toast.tone))
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(toastBackground(for: toast.tone))
            .clipShape(Capsule())
            .overlay(
                Capsule()
                    .strokeBorder(toastBorderColor(for: toast.tone), lineWidth: toast.tone == .error ? 0 : 0.8)
            )
            .shadow(color: .black.opacity(0.18), radius: 12, x: 0, y: 6)
            .padding(.horizontal, 24)
            .transition(.scale(scale: 0.96).combined(with: .opacity))
            .zIndex(10)
        }
    }

    private func toastForegroundColor(for tone: PurchaseManager.ToastTone) -> Color {
        tone == .error ? .white : .primary
    }

    private func toastBackground(for tone: PurchaseManager.ToastTone) -> AnyShapeStyle {
        if tone == .error {
            return AnyShapeStyle(Color.red)
        }
        #if os(iOS)
        return AnyShapeStyle(Color(uiColor: .systemBackground))
        #elseif os(macOS)
        return AnyShapeStyle(Color(nsColor: .windowBackgroundColor))
        #endif
    }

    private func toastBorderColor(for tone: PurchaseManager.ToastTone) -> Color {
        tone == .error ? .clear : Color.primary.opacity(0.12)
    }
}

struct HeaderAccessBadge: View {
    let status: AccessStatus

    var body: some View {
        HStack(spacing: 3) {
            Text(labelText)
                .font(.system(size: 11.5, weight: .semibold))
                .foregroundStyle(status.isUnlimited ? Color.accentColor : .primary)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)

            if !status.isUnlimited {
                Image(systemName: "arrow.up.circle.fill")
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(Color.accentColor)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 5)
        .background(Capsule().fill(Color.secondary.opacity(0.10)))
        #if os(macOS)
        .help(helpText)
        #endif
    }

    private var labelText: String {
        if status.isUnlimited {
            return String(syncaLocalized: "access.status_unlimited_badge", bundle: .main)
        }
        return freeInlineLabel
    }

    private var helpText: String {
        if status.isUnlimited { return String(syncaLocalized: "access.status_unlimited", bundle: .main) }
        return String(format: String(syncaLocalized: "access.status_free", bundle: .main), status.todayUsed, status.todayLimit ?? 20)
    }

    private var freeInlineLabel: String {
        String(syncaLocalized: "access.free_title", bundle: .main)
    }
}

struct AccessStatusPill: View {
    let status: AccessStatus
    var compact = false
    var emphasizeUpgrade = false
    var showUpgradeIndicator = false

    var body: some View {
        HStack(spacing: compact ? 4 : 6) {
            Text(labelText)
                .font(.system(size: compact ? 11 : 12, weight: .semibold))
                .foregroundStyle(status.isUnlimited ? Color.accentColor : .primary)
                .lineLimit(1)
                .fixedSize(horizontal: true, vertical: false)

            if !status.isUnlimited && showUpgradeIndicator {
                Image(systemName: "arrow.up.circle.fill")
                    .font(.system(size: compact ? 12 : 13, weight: .bold))
                    .foregroundStyle(Color.accentColor)
            }
        }
        .padding(.horizontal, compact ? 9 : 10)
        .padding(.vertical, compact ? 4 : 6)
        .background(
            Capsule()
                .fill(status.isUnlimited ? Color.accentColor.opacity(0.12) : Color.primary.opacity(0.06))
        )
        .overlay(
            Capsule()
                .strokeBorder(borderColor, lineWidth: showUpgradeIndicator && emphasizeUpgrade ? 1 : 0)
        )
        #if os(macOS)
        .help(helpText)
        #endif
    }

    private var labelText: String {
        if status.isUnlimited {
            return String(syncaLocalized: "access.status_unlimited_badge", bundle: .main)
        }
        return freeInlineLabel
    }

    private var borderColor: Color {
        status.isUnlimited ? Color.clear : Color.accentColor.opacity(emphasizeUpgrade ? 0.25 : 0)
    }

    private var helpText: String {
        if status.isUnlimited { return String(syncaLocalized: "access.status_unlimited", bundle: .main) }
        return String(format: String(syncaLocalized: "access.status_free", bundle: .main), status.todayUsed, status.todayLimit ?? 20)
    }

    private var freeInlineLabel: String {
        "\(String(syncaLocalized: "access.free_title", bundle: .main)) \(status.todayUsed)/\(status.todayLimit ?? 20)"
    }
}

#if os(iOS)
private struct AccessSheetBackground: ViewModifier {
    @ViewBuilder
    func body(content: Content) -> some View {
        if #available(iOS 16.4, *) {
            content.presentationBackground(Color(uiColor: .systemBackground))
        } else {
            content.background(Color(uiColor: .systemBackground))
        }
    }
}
#endif

private struct AccessContentHeightKey: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

private struct AccessModuleCard<Content: View>: View {
    enum Style {
        case neutral
        case accent
    }

    let style: Style
    private let content: Content

    init(style: Style, @ViewBuilder content: () -> Content) {
        self.style = style
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            content
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(background, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private var background: AnyShapeStyle {
        switch style {
        case .neutral:
            return AnyShapeStyle(Color.secondary.opacity(0.08))
        case .accent:
            return AnyShapeStyle(
                LinearGradient(
                    colors: [Color.accentColor.opacity(0.14), Color.accentColor.opacity(0.05)],
                    startPoint: .topLeading,
                    endPoint: .bottomTrailing
                )
            )
        }
    }
}

private struct PlanActionButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .padding(.horizontal, 14)
            .padding(.vertical, 12)
            .background(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .fill(Color.accentColor.opacity(configuration.isPressed ? 0.75 : 1))
            )
            .foregroundStyle(Color.syncaOnAccent)
    }
}

private struct PlanPurchaseInteractivity: ViewModifier {
    let isInteractionEnabled: Bool
    let isBusy: Bool

    func body(content: Content) -> some View {
        content
            .disabled(!isInteractionEnabled)
            .allowsHitTesting(isInteractionEnabled)
            .overlay {
                if isBusy {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .fill(Color.black.opacity(0.03))
                }
            }
    }
}

private extension View {
    func planPurchaseInteractivity(isInteractionEnabled: Bool, isBusy: Bool) -> some View {
        modifier(PlanPurchaseInteractivity(isInteractionEnabled: isInteractionEnabled, isBusy: isBusy))
    }
}

private struct LegalDocument: Identifiable {
    let url: URL
    let title: LocalizedStringKey
    var id: URL { url }
}

private struct LegalDocumentSheet: View {
    let document: LegalDocument
    @State private var isLoading = true
    @State private var didFail = false
    @State private var reloadID = UUID()
    var body: some View {
        #if os(iOS)
        LegalSafariView(url: document.url).ignoresSafeArea()
        #else
        VStack(spacing: 0) {
            MacSheetHeader(title: document.title)
            Divider()
            ZStack {
                LegalWebView(url: document.url, isLoading: $isLoading, didFail: $didFail)
                    .id(reloadID)
                    .opacity(didFail ? 0 : 1)
                    .accessibilityHidden(didFail)
                if didFail {
                    VStack(spacing: 16) {
                        Text("ai_browser.load_failed")
                            .font(.body)
                            .multilineTextAlignment(.center)
                        Button("common.retry") {
                            didFail = false
                            isLoading = true
                            reloadID = UUID()
                        }
                        .buttonStyle(.bordered)
                    }
                    .padding(24)
                } else if isLoading {
                    ProgressView("message_list.loading")
                        .padding(20)
                        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12))
                }
            }
        }
        .frame(width: min(680, (NSScreen.main?.visibleFrame.width ?? 800) - 80),
               height: min(680, (NSScreen.main?.visibleFrame.height ?? 800) - 100))
        #endif
    }
}

#if os(iOS)
private struct LegalSafariView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController {
        let controller = SFSafariViewController(url: url)
        controller.dismissButtonStyle = .close
        return controller
    }
    func updateUIViewController(_ controller: SFSafariViewController, context: Context) {}
}
#else
private struct LegalWebView: NSViewRepresentable {
    let url: URL
    @Binding var isLoading: Bool
    @Binding var didFail: Bool

    func makeCoordinator() -> Coordinator { Coordinator(isLoading: $isLoading, didFail: $didFail) }
    func makeNSView(context: Context) -> WKWebView {
        let view = WKWebView()
        view.navigationDelegate = context.coordinator
        view.load(URLRequest(url: url))
        return view
    }
    func updateNSView(_ view: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate {
        @Binding var isLoading: Bool
        @Binding var didFail: Bool

        init(isLoading: Binding<Bool>, didFail: Binding<Bool>) {
            _isLoading = isLoading
            _didFail = didFail
        }

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url,
                  url.scheme?.lowercased() == "https",
                  url.host != nil, url.user == nil, url.password == nil else {
                decisionHandler(.cancel)
                if action.targetFrame?.isMainFrame != false {
                    isLoading = false
                    didFail = true
                }
                return
            }
            if action.targetFrame == nil {
                decisionHandler(.cancel)
                webView.load(action.request)
            } else { decisionHandler(.allow) }
        }

        func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
            isLoading = true
            didFail = false
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            isLoading = false
            didFail = false
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            handleFailure(error)
        }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            handleFailure(error)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            isLoading = false
            didFail = true
        }

        private func handleFailure(_ error: Error) {
            guard (error as NSError).code != NSURLErrorCancelled else { return }
            isLoading = false
            didFail = true
        }
    }
}
#endif
