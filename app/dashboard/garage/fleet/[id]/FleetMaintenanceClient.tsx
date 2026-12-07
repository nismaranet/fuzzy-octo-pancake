"use client";

import React, { useState, useEffect, useMemo } from "react";
import {
  AlertCircle,
  Wrench,
  Calendar,
  Receipt,
  Info,
  Ticket,
  Sparkles,
  Lock,
  RefreshCw,
  MapPin,
  Truck,
} from "lucide-react";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import { useRouter } from "next/navigation";
import VoucherPickerModal, {
  VoucherTriggerBar,
} from "@/components/voucher/VoucherPickerModal";
import {
  FLEET_PART_KEYS,
  type ComponentAction,
  type FleetMaintenanceEvaluation,
  type FleetPartKey,
  validateAndPriceMaintenanceSelection,
} from "@/lib/fleetMaintenance";

interface FleetMaintenanceClientProps {
  fleetId: string;
  evaluation: FleetMaintenanceEvaluation;
}

export default function FleetMaintenanceClient({
  fleetId,
  evaluation,
}: FleetMaintenanceClientProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isVoucherModalOpen, setIsVoucherModalOpen] = useState(false);
  const [isStoringVoucherModalOpen, setIsStoringVoucherModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [storingVouchers, setStoringVouchers] = useState<any[]>([]);
  const [selectedVoucherId, setSelectedVoucherId] = useState<string | null>(
    null,
  );
  const [selectedStoringVoucherId, setSelectedStoringVoucherId] = useState<string | null>(
    null,
  );
  const [isLoadingVouchers, setIsLoadingVouchers] = useState(false);
  const [quote, setQuote] = useState<any | null>(null);
  const [isLoadingQuote, setIsLoadingQuote] = useState(false);
  const [selections, setSelections] = useState<
    Record<FleetPartKey, ComponentAction>
  >(() => ({ ...evaluation.defaultSelections }));

  const router = useRouter();

  // Sync defaults when modal opens or evaluation prop changes
  useEffect(() => {
    if (isModalOpen) {
      // Pre-select mandatory items; if pure early-service (no mandatory), auto-pick the first eligible item
      const nextSelections: Record<FleetPartKey, ComponentAction> = {
        ...evaluation.defaultSelections,
      };
      if (!evaluation.hasMandatoryAny) {
        const firstEligible = FLEET_PART_KEYS.map((k) => evaluation.parts[k]).find(
          (p) => p.allowMaintain || p.allowReplace,
        );
        if (firstEligible) {
          nextSelections[firstEligible.key] = firstEligible.allowMaintain
            ? "maintenance"
            : "replace";
        }
      }
      setSelections(nextSelections);
      setIsLoadingVouchers(true);
      Promise.all([
        fetch("/api/vouchers/my?category=FLEET_MAINTENANCE&status=ACTIVE", {
          ...NO_CACHE_FETCH_OPTIONS,
        }).then((r) => r.json()),
        fetch("/api/vouchers/my?category=STORING_DELIVERY&status=ACTIVE", {
          ...NO_CACHE_FETCH_OPTIONS,
        }).then((r) => r.json()),
      ])
        .then(([maintData, storingData]) => {
          if (maintData?.success && Array.isArray(maintData.vouchers)) {
            setVouchers(maintData.vouchers);
          }
          if (storingData?.success && Array.isArray(storingData.vouchers)) {
            setStoringVouchers(storingData.vouchers);
          }
        })
        .catch(console.error)
        .finally(() => setIsLoadingVouchers(false));
    } else {
      setSelectedVoucherId(null);
      setSelectedStoringVoucherId(null);
      setError(null);
    }
  }, [isModalOpen, evaluation]);

  const priced = useMemo(
    () => validateAndPriceMaintenanceSelection(evaluation, selections),
    [evaluation, selections],
  );

  // Fetch live Storing Unit / Dual-Mode quote whenever modal opens or orderType changes
  useEffect(() => {
    if (!isModalOpen) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    setIsLoadingQuote(true);
    fetch(
      `/api/fleet/maintenance/quote?fleetId=${encodeURIComponent(fleetId)}&type=${priced.orderType}`,
      { ...NO_CACHE_FETCH_OPTIONS },
    )
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.success) {
          setQuote(data.quote);
        }
      })
      .catch(console.error)
      .finally(() => {
        if (!cancelled) setIsLoadingQuote(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isModalOpen, fleetId, priced.orderType]);

  const selectedVoucher = vouchers.find((v) => v._id === selectedVoucherId);
  const selectedStoringVoucher = storingVouchers.find(
    (v) => v._id === selectedStoringVoucherId,
  );
  const totalComponentCost = priced.valid ? priced.totalComponentCost : 0;
  const isStoringDispatch =
    Boolean(quote?.storingEnabled) &&
    (quote?.serviceMode === "storing_parts" || quote?.serviceMode === "storing_towing");
  const isDropIn = Boolean(quote?.storingEnabled) && quote?.serviceMode === "drop_in";
  const baseDriverStoringFee = isStoringDispatch
    ? Number(quote?.driverStoringFee ?? 0)
    : evaluation.adminFee;

  let storingVoucherDiscount = 0;
  if (isStoringDispatch && selectedStoringVoucher && baseDriverStoringFee > 0) {
    if (selectedStoringVoucher.discountType === "percentage") {
      storingVoucherDiscount = Math.round(
        baseDriverStoringFee * (selectedStoringVoucher.discountValue / 100),
      );
      if (selectedStoringVoucher.maxDiscount > 0) {
        storingVoucherDiscount = Math.min(
          storingVoucherDiscount,
          selectedStoringVoucher.maxDiscount,
        );
      }
    } else if (selectedStoringVoucher.discountType === "fixed") {
      storingVoucherDiscount = Math.min(
        baseDriverStoringFee,
        selectedStoringVoucher.discountValue,
      );
    }
    storingVoucherDiscount = Math.max(
      0,
      Math.min(baseDriverStoringFee, storingVoucherDiscount),
    );
  }

  const adminFee = Math.max(0, baseDriverStoringFee - storingVoucherDiscount);

  let voucherDiscount = 0;
  if (selectedVoucher && totalComponentCost > 0) {
    if (selectedVoucher.discountType === "percentage") {
      voucherDiscount = Math.round(
        totalComponentCost * (selectedVoucher.discountValue / 100),
      );
      if (selectedVoucher.maxDiscount > 0) {
        voucherDiscount = Math.min(voucherDiscount, selectedVoucher.maxDiscount);
      }
    } else if (selectedVoucher.discountType === "fixed") {
      voucherDiscount = Math.min(
        totalComponentCost,
        selectedVoucher.discountValue,
      );
    }
    voucherDiscount = Math.max(0, Math.min(totalComponentCost, voucherDiscount));
  }

  const finalComponentCost = Math.max(0, totalComponentCost - voucherDiscount);
  const totalPrice = priced.valid ? finalComponentCost + adminFee : 0;

  const setPartAction = (key: FleetPartKey, action: ComponentAction) => {
    setError(null);
    setSelections((prev) => ({ ...prev, [key]: action }));
  };

  const handleSubmit = async () => {
    if (!priced.valid) {
      setError(priced.error || "Pilih minimal satu komponen.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/fleet/maintenance", {
        method: "POST",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
          Pragma: "no-cache",
          "Cache-Control": "no-cache",
        },
        body: JSON.stringify({
          fleetId,
          selections,
          voucherId: selectedVoucherId || undefined,
          storingVoucherId:
            isStoringDispatch && baseDriverStoringFee > 0
              ? selectedStoringVoucherId || undefined
              : undefined,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(
          data.error || "Terjadi kesalahan saat memproses permintaan.",
        );
      }

      setIsModalOpen(false);
      router.refresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const triggerStyle = evaluation.hasMandatoryReplace
    ? "bg-red-500 hover:bg-red-600 text-white shadow-lg hover:shadow-red-500/25"
    : evaluation.hasMandatoryMaintenance
      ? "bg-primary hover:bg-primary/90 text-white shadow-lg hover:shadow-primary/25"
      : "bg-sky-500/15 hover:bg-sky-500/25 text-sky-400 border border-sky-500/30";

  const triggerLabel = evaluation.hasMandatoryReplace
    ? "Request Penggantian"
    : evaluation.hasMandatoryMaintenance
      ? "Request Maintenance"
      : "Servis Lebih Awal";

  return (
    <>
      <button
        onClick={() => setIsModalOpen(true)}
        className={`${triggerStyle} px-5 py-3 rounded-xl flex items-center gap-2 font-bold uppercase tracking-widest text-sm transition-all hover:-translate-y-0.5`}
      >
        {evaluation.hasMandatoryReplace ? (
          <RefreshCw size={17} />
        ) : evaluation.hasMandatoryMaintenance ? (
          <Wrench size={17} />
        ) : (
          <Sparkles size={17} />
        )}
        {triggerLabel}
      </button>

      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-sm">
          <div className="bg-card border border-border rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200 max-h-[92vh] flex flex-col">
            <div className="p-5 border-b border-border/50 bg-muted/30 shrink-0">
              <h2 className="text-lg font-black uppercase italic tracking-wider flex items-center gap-2">
                <AlertCircle
                  className={
                    priced.orderType === "replace"
                      ? "text-red-500"
                      : evaluation.hasMandatoryMaintenance
                        ? "text-amber-500"
                        : "text-sky-400"
                  }
                />
                {evaluation.hasMandatoryAny
                  ? "Konfirmasi Servis & Bundling"
                  : "Servis / Ganti Lebih Awal"}
              </h2>
              <p className="text-xs text-muted-foreground mt-1">
                Anda dapat menggabungkan komponen yang sudah mencapai ≥50% dalam
                1 tiket untuk hemat biaya admin & antrean garasi.
              </p>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto flex-1">
              {error && (
                <div className="bg-red-500/10 border border-red-500/20 text-red-500 p-3 rounded-xl text-sm font-medium">
                  {error}
                </div>
              )}

              {/* Component Selection Cards */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                  <Wrench size={14} /> Pilih Aksi Per Komponen
                </h3>

                <div className="space-y-2.5">
                  {FLEET_PART_KEYS.map((key) => {
                    const part = evaluation.parts[key];
                    const currentAction = selections[key];
                    const isEligible = part.allowMaintain || part.allowReplace;

                    return (
                      <div
                        key={key}
                        className={`rounded-xl border p-3.5 transition-colors ${
                          currentAction === "replace"
                            ? "bg-red-500/5 border-red-500/30"
                            : currentAction === "maintenance"
                              ? "bg-amber-500/5 border-amber-500/30"
                              : "bg-background/50 border-border/50"
                        } ${!isEligible ? "opacity-55" : ""}`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm">
                              {part.label}
                            </span>
                            {part.mustReplace ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-red-500/15 text-red-400 border border-red-500/30">
                                <Lock size={10} /> Wajib Ganti
                              </span>
                            ) : part.mustMaintain ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/30">
                                <Lock size={10} /> Wajib Servis
                              </span>
                            ) : isEligible ? (
                              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-400 border border-sky-500/30">
                                Bisa Sekalian
                              </span>
                            ) : (
                              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                Masih Prima
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-muted-foreground font-semibold text-right">
                            <span>
                              Pakai {part.cycleUsagePercent}% • Wear{" "}
                              {part.wearPercent.toFixed(1)}%
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            disabled={part.isMandatory}
                            onClick={() => setPartAction(key, "none")}
                            className={`px-2 py-2 rounded-lg text-[11px] font-bold transition-all border ${
                              currentAction === "none"
                                ? "bg-muted text-foreground border-border"
                                : "bg-background/60 text-muted-foreground border-border/40 hover:bg-muted/60"
                            } disabled:opacity-35 disabled:cursor-not-allowed`}
                          >
                            Lewati
                          </button>

                          <button
                            type="button"
                            disabled={!part.allowMaintain}
                            onClick={() => setPartAction(key, "maintenance")}
                            className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all border flex flex-col items-center leading-tight ${
                              currentAction === "maintenance"
                                ? "bg-amber-500 text-black border-amber-400 shadow-sm"
                                : "bg-background/60 text-foreground border-border/40 hover:border-amber-500/50"
                            } disabled:opacity-35 disabled:cursor-not-allowed`}
                          >
                            <span>Rutin</span>
                            <span className="text-[10px] opacity-80 font-semibold">
                              {part.maintCost.toLocaleString("id-ID")} NC •{" "}
                              {part.maintDays}h
                            </span>
                          </button>

                          <button
                            type="button"
                            disabled={!part.allowReplace}
                            onClick={() => setPartAction(key, "replace")}
                            className={`px-2 py-1.5 rounded-lg text-[11px] font-bold transition-all border flex flex-col items-center leading-tight ${
                              currentAction === "replace"
                                ? "bg-red-500 text-white border-red-400 shadow-sm"
                                : "bg-background/60 text-foreground border-border/40 hover:border-red-500/50"
                            } disabled:opacity-35 disabled:cursor-not-allowed`}
                          >
                            <span>Ganti Baru</span>
                            <span className="text-[10px] opacity-85 font-semibold">
                              {part.replaceCost.toLocaleString("id-ID")} NC •{" "}
                              {part.replaceDays}h
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Estimated Duration */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                  <Calendar size={14} /> Estimasi Waktu (Termasuk Boost Mekanik)
                </h3>
                <div className="bg-background/50 border border-border/50 p-3.5 rounded-xl flex items-center justify-between">
                  <span className="text-sm font-medium">
                    Total Durasi Bengkel ({priced.items.length} komponen)
                  </span>
                  <span className="font-black text-amber-500">
                    {priced.valid ? priced.serviceDuration : 0} Hari
                  </span>
                </div>
              </div>

              {/* Voucher Selector Section */}
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center justify-between">
                  <span className="flex items-center gap-2">
                    <Ticket size={14} className="text-emerald-400" /> Kupon /
                    Voucher Servis
                  </span>
                  {vouchers.length > 0 && (
                    <span className="text-[10px] bg-emerald-500/20 text-emerald-400 font-bold px-2 py-0.5 rounded-full border border-emerald-500/30">
                      {vouchers.length} Tersedia
                    </span>
                  )}
                </h3>

                <VoucherTriggerBar
                  vouchers={vouchers}
                  selectedVoucher={selectedVoucher}
                  isLoading={isLoadingVouchers}
                  onOpenModal={() => setIsVoucherModalOpen(true)}
                  onRemoveVoucher={() => setSelectedVoucherId(null)}
                  accentColor="emerald"
                />
              </div>

              {/* Slot 2: Voucher Ongkir Storing (hanya muncul saat mode Storing & ongkir driver > 0) */}
              {isStoringDispatch && baseDriverStoringFee > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center justify-between">
                    <span className="flex items-center gap-2">
                      <Ticket size={14} className="text-primary" /> Kupon /
                      Voucher Ongkir Storing
                    </span>
                    {storingVouchers.length > 0 && (
                      <span className="text-[10px] bg-primary/20 text-primary font-bold px-2 py-0.5 rounded-full border border-primary/30">
                        {storingVouchers.length} Tersedia
                      </span>
                    )}
                  </h3>

                  <VoucherTriggerBar
                    vouchers={storingVouchers}
                    selectedVoucher={selectedStoringVoucher}
                    isLoading={isLoadingVouchers}
                    onOpenModal={() => setIsStoringVoucherModalOpen(true)}
                    onRemoveVoucher={() => setSelectedStoringVoucherId(null)}
                    accentColor="teal"
                  />
                </div>
              )}

              {/* Storing Unit Route & Mode Preview */}
              {quote?.storingEnabled && (
                <div className="rounded-xl border border-primary/30 bg-primary/5 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-primary flex items-center gap-1.5">
                      <Truck size={14} />
                      {isDropIn
                        ? "Drop-in Bengkel Kantor (0 km)"
                        : quote.serviceMode === "storing_towing"
                          ? "Towing Ganti Part ke Hub via Storing Unit"
                          : "Antar Sparepart via Divisi Storing Unit"}
                    </span>
                    {isLoadingQuote && (
                      <span className="text-[11px] text-muted-foreground">Menghitung...</span>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground space-y-1">
                    <p className="flex items-center gap-1.5 text-foreground">
                      <MapPin size={13} className="text-primary shrink-0" />
                      {isDropIn ? (
                        <span>
                          Armada berada di <strong>{quote.selectedHub?.label || quote.fleetLocation?.cityName}</strong> — langsung diproses Staff Kantor tanpa ongkir Storing.
                        </span>
                      ) : (
                        <span>
                          Rute Storing: <strong>{quote.dispatchFromCity}</strong> &rarr;{" "}
                          <strong>{quote.dispatchToCity}</strong> (Est.{" "}
                          <strong>{Number(quote.estimatedDistanceKm || 0).toLocaleString("id-ID")} km</strong>)
                        </span>
                      )}
                    </p>
                    {!isDropIn && quote.billingMode === "company_subsidized" && (
                      <p className="text-emerald-400 font-medium">
                        Ongkir Storing ({Number(quote.storingTotalFee || 0).toLocaleString("id-ID")} NC) ditanggung penuh oleh subsidi perusahaan.
                      </p>
                    )}
                    {!isDropIn && quote.billingMode === "split" && (
                      <p className="text-sky-400 font-medium">
                        Bagi biaya: Anda membayar {quote.driverSharePercent}% ({Number(quote.driverStoringFee || 0).toLocaleString("id-ID")} NC), perusahaan mensubsidi {Number(quote.companySubsidyFee || 0).toLocaleString("id-ID")} NC.
                      </p>
                    )}
                    {!isDropIn && Array.isArray(quote.activeEvents) && quote.activeEvents.length > 0 && (
                      <div className="pt-1.5 mt-1 border-t border-primary/20 space-y-1">
                        {quote.activeEvents.map((ev: any) => (
                          <p key={ev.id} className="text-[11px] text-amber-300 flex items-start gap-1.5">
                            <Sparkles size={12} className="shrink-0 mt-0.5 text-amber-400" />
                            <span>
                              <strong>Promo / Event Aktif: {ev.title}</strong>
                              {ev.description ? `: ${ev.description}` : ""}
                              {ev.endsAt
                                ? ` (s/d ${new Date(ev.endsAt).toLocaleString("id-ID", { timeZone: "Asia/Jakarta", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })} WIB)`
                                : ""}
                            </span>
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Cost Breakdown */}
              <div className="space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                  <Receipt size={14} /> Rincian Biaya
                </h3>
                <div className="bg-background/50 border border-border/50 p-4 rounded-xl space-y-2">
                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">
                      Biaya Komponen
                    </span>
                    <span className="font-medium">
                      {totalComponentCost.toLocaleString("id-ID")} NC
                    </span>
                  </div>

                  {voucherDiscount > 0 && selectedVoucher && (
                    <div className="flex justify-between text-sm text-emerald-400 font-medium">
                      <span className="flex items-center gap-1">
                        <Ticket size={13} /> Diskon Voucher (
                        {selectedVoucher.discountType === "percentage"
                          ? `${selectedVoucher.discountValue}%`
                          : "Fixed"}
                        )
                      </span>
                      <span>
                        -{voucherDiscount.toLocaleString("id-ID")} NC
                      </span>
                    </div>
                  )}

                  <div className="flex justify-between text-sm">
                    <span className="text-muted-foreground">
                      {isStoringDispatch
                        ? quote.billingMode === "company_subsidized"
                          ? "Ongkir Storing Unit (Disubsidi)"
                          : "Ongkir Storing Unit"
                        : "Biaya Admin (Bengkel Kantor)"}
                    </span>
                    <span className="font-medium">
                      {baseDriverStoringFee.toLocaleString("id-ID")} NC
                    </span>
                  </div>

                  {isStoringDispatch && storingVoucherDiscount > 0 && selectedStoringVoucher && (
                    <div className="flex justify-between text-sm text-primary font-medium">
                      <span className="flex items-center gap-1">
                        <Ticket size={13} /> Diskon Voucher Ongkir (
                        {selectedStoringVoucher.discountType === "percentage"
                          ? `${selectedStoringVoucher.discountValue}%`
                          : "Fixed"}
                        )
                      </span>
                      <span>
                        -{storingVoucherDiscount.toLocaleString("id-ID")} NC
                      </span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-border/50 flex justify-between">
                    <span className="font-bold uppercase">
                      Total Pembayaran
                    </span>
                    <span className="font-black text-emerald-500 text-lg">
                      {totalPrice.toLocaleString("id-ID")} NC
                    </span>
                  </div>
                </div>
              </div>

              <div className="bg-accent-sky/10 border border-accent-sky/20 p-3 rounded-xl flex gap-3 text-accent-sky items-start">
                <Info size={16} className="shrink-0 mt-0.5" />
                <p className="text-xs font-medium leading-relaxed">
                  {isStoringDispatch
                    ? "Saldo NC langsung dipotong saat pesanan dibuat (otomatis kembali jika dibatalkan sebelum diambil kru). Armada dikunci sementara menunggu kru Storing tiba dan memulai pengerjaan servis."
                    : "Permintaan dikirim ke Staff Bengkel Kantor untuk dikonfirmasi. Saldo NC dipotong saat disetujui dan kendaraan masuk slot garasi yang tersedia."}
                </p>
              </div>
            </div>

            <div className="p-4 border-t border-border/50 bg-muted/30 flex justify-end gap-3 shrink-0">
              <button
                onClick={() => setIsModalOpen(false)}
                disabled={isSubmitting}
                className="px-5 py-2.5 rounded-xl font-bold uppercase tracking-widest text-sm text-muted-foreground hover:bg-background transition-colors disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={handleSubmit}
                disabled={isSubmitting || !priced.valid}
                className="bg-primary hover:bg-primary/90 text-primary-foreground px-5 py-2.5 rounded-xl font-bold uppercase tracking-widest text-sm transition-all disabled:opacity-50 flex items-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <div className="w-4 h-4 border-2 border-primary-foreground/30 border-t-primary-foreground rounded-full animate-spin" />
                    Memproses...
                  </>
                ) : (
                  "Kirim Permintaan"
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Dedicated Voucher Picker Modal (Komponen Servis) */}
      <VoucherPickerModal
        isOpen={isVoucherModalOpen}
        onClose={() => setIsVoucherModalOpen(false)}
        vouchers={vouchers}
        selectedVoucherId={selectedVoucherId}
        onSelectVoucher={(id) => setSelectedVoucherId(id)}
        title="Pilih Kupon Servis"
        categoryLabel="Servis & Perawatan"
      />

      {/* Dedicated Voucher Picker Modal (Ongkir Storing Unit) */}
      <VoucherPickerModal
        isOpen={isStoringVoucherModalOpen}
        onClose={() => setIsStoringVoucherModalOpen(false)}
        vouchers={storingVouchers}
        selectedVoucherId={selectedStoringVoucherId}
        onSelectVoucher={(id) => setSelectedStoringVoucherId(id)}
        title="Pilih Kupon Ongkir Storing"
        categoryLabel="Ongkir Storing Unit"
      />
    </>
  );
}
