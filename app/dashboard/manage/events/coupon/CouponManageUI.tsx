"use client";

import React, { useState, useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import {
  Plus,
  Ticket,
  Coins,
  ShieldCheck,
  Calendar,
  Clock,
  ExternalLink,
  Edit2,
  Trash2,
  PowerOff,
  Search,
  Upload,
  X,
  Copy,
  Check,
  Users,
  Gift,
  Target,
  Fuel,
  Shuffle,
  Loader2,
} from "lucide-react";
import { compressImageToWebP } from "@/lib/imageUtils";
import { NO_CACHE_FETCH_OPTIONS } from "@/lib/antiCache";
import { showAlert, showConfirm } from "@/lib/dialog";
import { formatWIBDateTimeLocal } from "@/lib/utils";
import {
  createCouponAction,
  updateCouponAction,
  closeCouponAction,
  deleteCouponAction,
} from "@/app/actions/couponActions";
import {
  type CouponMaxDiscountOption,
  type CouponQuestConfig,
  type CouponQuestType,
  type CouponRewardPoolItem,
  type CouponType,
  type CouponVoucherCategory,
  type CouponVoucherConfig,
  COUPON_QUEST_TYPE_LABELS,
  COUPON_TYPE_LABELS,
  VOUCHER_CATEGORY_LABELS,
  formatPoolItemSummary,
  getCouponRewardSummary,
} from "@/lib/couponShared";

function createDefaultVoucherConfig(
  category: CouponVoucherCategory = "NC_BOOSTER"
): CouponVoucherConfig {
  if (category === "FLEET_BUY") {
    return {
      category: "FLEET_BUY",
      title: "",
      description: "",
      discountType: "percentage",
      minValue: 25,
      maxValue: 50,
      valueStep: 5,
      minDurationHours: 0,
      maxDurationHours: 0,
      maxDiscountOptions: [
        { value: 50000, weight: 80 },
        { value: 0, weight: 20 },
      ],
      expiresInDays: 30,
    };
  }
  return {
    category,
    title: "",
    description: "",
    discountType: "percentage",
    minValue: 10,
    maxValue: 30,
    valueStep: 5,
    minDurationHours: category === "NC_BOOSTER" ? 2 : 0,
    maxDurationHours: category === "NC_BOOSTER" ? 4 : 0,
    maxDiscountOptions: [],
    expiresInDays: 30,
  };
}

function VoucherConfigEditor({
  value,
  onChange,
  compact = false,
}: {
  value: CouponVoucherConfig;
  onChange: (next: CouponVoucherConfig) => void;
  compact?: boolean;
}) {
  const isBooster = value.category === "NC_BOOSTER";
  const isPercentage = isBooster || value.discountType === "percentage";
  const maxOpts: CouponMaxDiscountOption[] = Array.isArray(value.maxDiscountOptions)
    ? value.maxDiscountOptions
    : [];
  const totalOptWeight = maxOpts.reduce(
    (sum, o) => sum + Math.max(0, Number(o.weight || 0)),
    0
  );

  const updateMaxOpt = (idx: number, patch: Partial<CouponMaxDiscountOption>) => {
    const next = maxOpts.map((opt, i) => (i === idx ? { ...opt, ...patch } : opt));
    onChange({ ...value, maxDiscountOptions: next });
  };

  return (
    <div
      className={`space-y-3 rounded-xl border border-border bg-background/60 ${
        compact ? "p-3.5" : "p-4"
      }`}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-foreground block">
            Kategori Voucher
          </label>
          <select
            value={value.category}
            onChange={(e) => {
              const cat = e.target.value as CouponVoucherCategory;
              onChange({
                ...value,
                category: cat,
                discountType: cat === "NC_BOOSTER" ? "percentage" : value.discountType,
                minDurationHours:
                  cat === "NC_BOOSTER" ? Math.max(1, value.minDurationHours || 2) : 0,
                maxDurationHours:
                  cat === "NC_BOOSTER" ? Math.max(1, value.maxDurationHours || 3) : 0,
              });
            }}
            className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
          >
            {(Object.keys(VOUCHER_CATEGORY_LABELS) as CouponVoucherCategory[]).map(
              (cat) => (
                <option key={cat} value={cat} className="bg-card">
                  {VOUCHER_CATEGORY_LABELS[cat]}
                </option>
              )
            )}
          </select>
        </div>

        <div className="space-y-1">
          <label className="text-xs font-medium text-foreground block">
            Masa Berlaku Voucher (Hari)
          </label>
          <input
            type="number"
            min={1}
            max={365}
            value={value.expiresInDays}
            onChange={(e) =>
              onChange({
                ...value,
                expiresInDays: Math.max(1, Number(e.target.value || 30)),
              })
            }
            className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm font-mono tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
      </div>

      {/* Rentang Nilai Diskon / Boost */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground block">
            {isBooster ? "Min Boost (%)" : isPercentage ? "Min Diskon (%)" : "Min Potongan (NC)"}
          </label>
          <input
            type="number"
            min={1}
            max={isPercentage ? 100 : 1000000}
            value={value.minValue}
            onChange={(e) =>
              onChange({ ...value, minValue: Math.max(1, Number(e.target.value || 0)) })
            }
            className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm font-mono tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground block">
            {isBooster ? "Max Boost (%)" : isPercentage ? "Max Diskon (%)" : "Max Potongan (NC)"}
          </label>
          <input
            type="number"
            min={1}
            max={isPercentage ? 100 : 1000000}
            value={value.maxValue}
            onChange={(e) =>
              onChange({ ...value, maxValue: Math.max(1, Number(e.target.value || 0)) })
            }
            className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm font-mono tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground block">
            Kelipatan Acak
          </label>
          <input
            type="number"
            min={1}
            value={value.valueStep || (isPercentage ? 5 : 1000)}
            onChange={(e) =>
              onChange({
                ...value,
                valueStep: Math.max(1, Number(e.target.value || 1)),
              })
            }
            className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm font-mono tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
      </div>

      {/* Durasi Khusus NC Booster */}
      {isBooster && (
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground block">
              Min Durasi Boost (Jam)
            </label>
            <input
              type="number"
              min={1}
              max={168}
              value={value.minDurationHours || 2}
              onChange={(e) => {
                const minH = Math.max(1, Number(e.target.value || 1));
                onChange({
                  ...value,
                  minDurationHours: minH,
                  maxDurationHours: Math.max(minH, value.maxDurationHours || minH),
                });
              }}
              className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm font-mono tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground block">
              Max Durasi Boost (Jam)
            </label>
            <input
              type="number"
              min={1}
              max={168}
              value={value.maxDurationHours || value.minDurationHours || 2}
              onChange={(e) =>
                onChange({
                  ...value,
                  maxDurationHours: Math.max(
                    value.minDurationHours || 1,
                    Number(e.target.value || 1)
                  ),
                })
              }
              className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm font-mono tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>
      )}

      {/* Opsi Max Discount Acak (khusus voucher persentase non-booster) */}
      {!isBooster && isPercentage && (
        <div className="space-y-2.5 pt-2 border-t border-border">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-foreground">
                Opsi Batas Maksimal Potongan (Max Discount Acak)
              </p>
              <p className="text-[11px] text-muted-foreground">
                Isi 0 untuk Tanpa Batas (Unlimited). Kosongkan jika semua tanpa batas.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    maxDiscountOptions: [
                      { value: 50000, weight: 80 },
                      { value: 0, weight: 20 },
                    ],
                  })
                }
                className="px-2.5 py-1 rounded-md border border-border bg-muted hover:bg-accent text-[11px] font-medium text-foreground cursor-pointer"
              >
                Preset 50rb / Unlimited
              </button>
              <button
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    maxDiscountOptions: [
                      ...maxOpts,
                      { value: 20000, weight: 50 },
                    ],
                  })
                }
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-primary/15 border border-primary/30 text-primary text-[11px] font-semibold hover:bg-primary/25 cursor-pointer"
              >
                <Plus className="w-3 h-3" /> Opsi
              </button>
            </div>
          </div>

          {maxOpts.length > 0 && (
            <div className="space-y-2">
              {maxOpts.map((opt, idx) => {
                const pct =
                  totalOptWeight > 0
                    ? ((Math.max(0, Number(opt.weight || 0)) / totalOptWeight) * 100).toFixed(1)
                    : "0";
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-12 gap-2 items-center rounded-lg border border-border bg-card/70 p-2"
                  >
                    <div className="col-span-6">
                      <label className="text-[10px] text-muted-foreground block">
                        Max Discount (0 = Tanpa Batas)
                      </label>
                      <input
                        type="number"
                        min={0}
                        step={5000}
                        value={opt.value}
                        onChange={(e) =>
                          updateMaxOpt(idx, {
                            value: Math.max(0, Number(e.target.value || 0)),
                          })
                        }
                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono tabular-nums text-foreground"
                      />
                    </div>
                    <div className="col-span-4">
                      <label className="text-[10px] text-muted-foreground block">
                        Bobot ({pct}%)
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={opt.weight}
                        onChange={(e) =>
                          updateMaxOpt(idx, {
                            weight: Math.max(1, Number(e.target.value || 1)),
                          })
                        }
                        className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs font-mono tabular-nums text-foreground"
                      />
                    </div>
                    <div className="col-span-2 flex justify-end pt-3">
                      <button
                        type="button"
                        onClick={() =>
                          onChange({
                            ...value,
                            maxDiscountOptions: maxOpts.filter((_, i) => i !== idx),
                          })
                        }
                        aria-label="Hapus opsi maxDiscount"
                        className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function CouponManageUI({
  initialCoupons = [],
}: {
  initialCoupons: any[];
}) {
  const router = useRouter();
  const { data: session } = useSession();
  const [coupons, setCoupons] = useState<any[]>(initialCoupons);
  const [mounted, setMounted] = useState(false);
  const [activeTab, setActiveTab] = useState<"all" | "active" | "scheduled" | "history">("all");
  const [typeFilter, setTypeFilter] = useState<"all" | CouponType>("all");
  const [search, setSearch] = useState("");
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  // Modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isEditMode, setIsEditMode] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    setCoupons(initialCoupons);
  }, [initialCoupons]);

  const getInitialFormState = () => {
    const start = new Date();
    start.setHours(start.getHours() + 1, 0, 0, 0);
    const end = new Date();
    end.setDate(end.getDate() + 7);
    end.setHours(23, 59, 0, 0);

    return {
      nameCoupon: "",
      codeCoupon: "",
      description: "",
      type: "NC" as CouponType,
      minAmount: 5000,
      maxAmount: 15000,
      voucherConfig: createDefaultVoucherConfig("NC_BOOSTER"),
      rewardPool: [
        {
          id: "pool_1",
          label: "",
          weight: 50,
          rewardType: "NC" as const,
          minAmount: 5000,
          maxAmount: 15000,
        },
        {
          id: "pool_2",
          label: "",
          weight: 30,
          rewardType: "VOUCHER" as const,
          voucher: createDefaultVoucherConfig("NC_BOOSTER"),
        },
        {
          id: "pool_3",
          label: "",
          weight: 20,
          rewardType: "VOUCHER" as const,
          voucher: createDefaultVoucherConfig("FLEET_BUY"),
        },
      ] as CouponRewardPoolItem[],
      enableQuests: false,
      quests: [] as CouponQuestConfig[],
      maxClaims: 0,
      isScheduled: false,
      startDate: formatWIBDateTimeLocal(start),
      endDate: formatWIBDateTimeLocal(end),
      imageUrl: "",
    };
  };

  const [formData, setFormData] = useState(getInitialFormState());

  const formatDate = (dateString: string | Date) => {
    if (!mounted || !dateString) return "-";
    return (
      new Date(dateString).toLocaleString("id-ID", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
      }) + " WIB"
    );
  };

  const getStatus = (c: any): "active" | "scheduled" | "history" => {
    const now = Date.now();
    const startMs = c.startDate ? new Date(c.startDate).getTime() : 0;
    const endMs = c.endDate ? new Date(c.endDate).getTime() : 0;
    if (c.isScheduled && startMs > now) return "scheduled";
    if (c.isActive && (!endMs || endMs > now)) return "active";
    return "history";
  };

  const stats = useMemo(() => {
    let active = 0;
    let scheduled = 0;
    let totalClaims = 0;
    for (const c of coupons) {
      const st = getStatus(c);
      if (st === "active") active++;
      if (st === "scheduled") scheduled++;
      totalClaims += Array.isArray(c.driverClaims) ? c.driverClaims.length : 0;
    }
    return { total: coupons.length, active, scheduled, totalClaims };
  }, [coupons]);

  const filteredCoupons = useMemo(() => {
    return coupons.filter((c) => {
      const st = getStatus(c);
      if (activeTab !== "all" && st !== activeTab) return false;
      const cType = (c.type || "NC") as CouponType;
      if (typeFilter !== "all" && cType !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const hit =
          String(c.nameCoupon || "").toLowerCase().includes(q) ||
          String(c.codeCoupon || "").toLowerCase().includes(q) ||
          String(c.slug || "").toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [coupons, activeTab, typeFilter, search]);

  const openCreateModal = () => {
    setFormData(getInitialFormState());
    setIsEditMode(false);
    setEditingId(null);
    setBannerFile(null);
    setBannerPreview(null);
    setIsModalOpen(true);
  };

  const openEditModal = (c: any) => {
    setIsEditMode(true);
    setEditingId(c._id);
    setBannerFile(null);
    setBannerPreview(c.imageUrl || null);
    setFormData({
      nameCoupon: c.nameCoupon || "",
      codeCoupon: c.codeCoupon || "",
      description: c.description || "",
      type: (c.type || "NC") as CouponType,
      minAmount: Number(c.minAmount || 0),
      maxAmount: Number(c.maxAmount || 0),
      voucherConfig: c.voucherConfig
        ? {
            ...createDefaultVoucherConfig(c.voucherConfig.category || "NC_BOOSTER"),
            ...c.voucherConfig,
          }
        : createDefaultVoucherConfig("NC_BOOSTER"),
      rewardPool:
        Array.isArray(c.rewardPool) && c.rewardPool.length > 0
          ? c.rewardPool
          : getInitialFormState().rewardPool,
      enableQuests: Boolean(c.enableQuests),
      quests: Array.isArray(c.quests) ? c.quests : [],
      maxClaims: Number(c.maxClaims || 0),
      isScheduled: Boolean(c.isScheduled),
      startDate: c.startDate ? formatWIBDateTimeLocal(c.startDate) : getInitialFormState().startDate,
      endDate: c.endDate ? formatWIBDateTimeLocal(c.endDate) : getInitialFormState().endDate,
      imageUrl: c.imageUrl || "",
    });
    setIsModalOpen(true);
  };

  const handleGenerateCode = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "NSM";
    for (let i = 0; i < 5; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    setFormData((prev) => ({ ...prev, codeCoupon: code }));
  };

  const handleBannerSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isNPlus = (session?.user as any)?.nismaraplus?.status === true;
    const maxMb = isNPlus ? 5 : 3;
    if (file.size > maxMb * 1024 * 1024) {
      void showAlert(`Ukuran gambar maksimal ${maxMb} MB.`);
      return;
    }
    setBannerFile(file);
    setBannerPreview(URL.createObjectURL(file));
  };

  const addPoolItem = () => {
    setFormData((prev) => ({
      ...prev,
      rewardPool: [
        ...prev.rewardPool,
        {
          id: `pool_${Date.now()}`,
          label: "",
          weight: 20,
          rewardType: "NC",
          minAmount: 2000,
          maxAmount: 5000,
        },
      ],
    }));
  };

  const updatePoolItem = (idx: number, patch: Partial<CouponRewardPoolItem>) => {
    setFormData((prev) => ({
      ...prev,
      rewardPool: prev.rewardPool.map((item, i) =>
        i === idx ? { ...item, ...patch } : item
      ),
    }));
  };

  const addQuestItem = () => {
    setFormData((prev) => ({
      ...prev,
      quests: [
        ...prev.quests,
        {
          questId: `q_${Date.now()}`,
          title: "Selesaikan Pengiriman",
          description: "",
          type: "TOTAL_JOBS",
          target: 1,
        },
      ],
    }));
  };

  const updateQuestItem = (idx: number, patch: Partial<CouponQuestConfig>) => {
    setFormData((prev) => ({
      ...prev,
      quests: prev.quests.map((q, i) => (i === idx ? { ...q, ...patch } : q)),
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.nameCoupon.trim() || !formData.codeCoupon.trim()) {
      await showAlert("Nama kupon dan kode kupon wajib diisi.");
      return;
    }
    if (formData.type === "REWARD_POOL" && formData.rewardPool.length === 0) {
      await showAlert("Tambahkan minimal 1 item hadiah pada Loot Pool.");
      return;
    }
    if (formData.enableQuests && formData.quests.length === 0) {
      await showAlert("Tambahkan minimal 1 misi jika mode misi diaktifkan.");
      return;
    }

    setIsSubmitting(true);
    try {
      let finalImageUrl = formData.imageUrl;

      if (bannerFile) {
        const isNPlus = (session?.user as any)?.nismaraplus?.status === true;
        const isGif = isNPlus && bannerFile.type === "image/gif";
        const uploadFile = isGif ? bannerFile : await compressImageToWebP(bannerFile);
        const presignRes = await fetch("/api/upload", {
          method: "POST",
          ...NO_CACHE_FETCH_OPTIONS,
          headers: {
            ...NO_CACHE_FETCH_OPTIONS.headers,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            fileName: uploadFile.name,
            fileType: uploadFile.type,
            fileSize: uploadFile.size,
            folder: "events/coupons",
          }),
        });
        const presign = await presignRes.json();
        if (!presignRes.ok || !presign.signedUrl) {
          throw new Error(presign.error || "Gagal menyiapkan upload gambar.");
        }
        const putRes = await fetch(presign.signedUrl, {
          method: "PUT",
          headers: { "Content-Type": uploadFile.type },
          body: uploadFile,
        });
        if (!putRes.ok) throw new Error("Gagal mengunggah banner kupon.");
        finalImageUrl = presign.publicUrl;
      }

      const payload = {
        nameCoupon: formData.nameCoupon,
        codeCoupon: formData.codeCoupon,
        description: formData.description,
        type: formData.type,
        minAmount: Number(formData.minAmount),
        maxAmount: Number(formData.maxAmount),
        voucherConfig: formData.type === "VOUCHER" ? formData.voucherConfig : null,
        rewardPool: formData.type === "REWARD_POOL" ? formData.rewardPool : [],
        enableQuests: formData.enableQuests,
        quests: formData.enableQuests ? formData.quests : [],
        maxClaims: Number(formData.maxClaims || 0),
        isScheduled: formData.isScheduled,
        startDate: formData.startDate,
        endDate: formData.endDate,
        imageUrl: finalImageUrl,
      };

      const res =
        isEditMode && editingId
          ? await updateCouponAction(editingId, payload)
          : await createCouponAction(payload);

      if (!res.success) {
        throw new Error(res.error || "Gagal menyimpan kupon.");
      }

      setIsModalOpen(false);
      router.refresh();
      await showAlert(
        isEditMode ? "Kupon berhasil diperbarui." : "Kupon baru berhasil diterbitkan."
      );
    } catch (err: any) {
      await showAlert(err?.message || "Terjadi kesalahan saat menyimpan kupon.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCloseCoupon = async (id: string, name: string) => {
    const ok = await showConfirm(
      `Tutup kupon "${name}" sekarang? Driver tidak akan bisa mengeklaim kupon ini lagi.`
    );
    if (!ok) return;
    const res = await closeCouponAction(id);
    if (res.success) {
      router.refresh();
    } else {
      await showAlert(res.error || "Gagal menutup kupon.");
    }
  };

  const handleDeleteCoupon = async (id: string, name: string) => {
    const ok = await showConfirm(
      `Hapus permanen kupon "${name}" beserta riwayat klaimnya?`
    );
    if (!ok) return;
    const res = await deleteCouponAction(id);
    if (res.success) {
      router.refresh();
    } else {
      await showAlert(res.error || "Gagal menghapus kupon.");
    }
  };

  const totalPoolWeight = formData.rewardPool.reduce(
    (sum, item) => sum + Math.max(0, Number(item.weight || 0)),
    0
  );

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-foreground">
            Manajemen Kupon Event
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Buat kupon NC, Tiket Safebox, Voucher acak, atau Loot Pool multi-hadiah dengan misi opsional.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-primary text-primary-foreground font-semibold text-sm hover:opacity-90 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Buat Kupon Baru</span>
        </button>
      </div>

      {/* Summary Bar */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total Kupon</p>
          <p className="text-2xl font-bold text-foreground tabular-nums mt-1">
            {stats.total}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Sedang Aktif</p>
          <p className="text-2xl font-bold text-emerald-500 tabular-nums mt-1">
            {stats.active}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Terjadwal</p>
          <p className="text-2xl font-bold text-amber-500 tabular-nums mt-1">
            {stats.scheduled}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-card p-4">
          <p className="text-xs text-muted-foreground">Total Klaim Driver</p>
          <p className="text-2xl font-bold text-foreground tabular-nums mt-1">
            {stats.totalClaims.toLocaleString("id-ID")}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", "Semua"],
              ["active", "Aktif"],
              ["scheduled", "Terjadwal"],
              ["history", "Riwayat"],
            ] as const
          ).map(([tab, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => setActiveTab(tab)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold border transition cursor-pointer ${
                activeTab === tab
                  ? "bg-primary text-primary-foreground border-primary"
                  : "bg-card text-muted-foreground border-border hover:text-foreground"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as "all" | CouponType)}
            className="min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-xs font-medium text-foreground"
          >
            <option value="all">Semua Tipe Hadiah</option>
            <option value="NC">Nismara Coin (NC)</option>
            <option value="PENALTY_TICKET">Tiket Safebox</option>
            <option value="VOUCHER">Voucher Acak</option>
            <option value="REWARD_POOL">Multi-Hadiah (Loot Pool)</option>
          </select>

          <div className="relative">
            <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau kode..."
              className="w-full sm:w-56 min-h-[40px] pl-9 pr-3 py-2 rounded-lg border border-input bg-card text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </div>
        </div>
      </div>

      {/* Coupon Grid */}
      {filteredCoupons.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card/50 p-12 text-center space-y-2">
          <Ticket className="w-8 h-8 text-muted-foreground mx-auto" />
          <p className="text-sm font-semibold text-foreground">
            Tidak ada kupon yang cocok dengan filter.
          </p>
          <p className="text-xs text-muted-foreground">
            Ubah filter pencarian atau buat kupon baru di pojok kanan atas.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filteredCoupons.map((c) => {
            const status = getStatus(c);
            const cType = (c.type || "NC") as CouponType;
            const claimsCount = Array.isArray(c.driverClaims) ? c.driverClaims.length : 0;
            const maxClaims = Number(c.maxClaims || 0);
            const questCount = c.enableQuests && Array.isArray(c.quests) ? c.quests.length : 0;

            return (
              <div
                key={c._id}
                className="rounded-2xl border border-border bg-card overflow-hidden flex flex-col justify-between"
              >
                <div className="p-5 space-y-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-semibold border ${
                            status === "active"
                              ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                              : status === "scheduled"
                                ? "bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30"
                                : "bg-muted text-muted-foreground border-border"
                          }`}
                        >
                          {status === "active"
                            ? "Aktif"
                            : status === "scheduled"
                              ? "Terjadwal"
                              : "Selesai"}
                        </span>
                        <span className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-primary/10 text-primary border border-primary/25">
                          {COUPON_TYPE_LABELS[cType] || cType}
                        </span>
                        {questCount > 0 && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30">
                            <Target className="w-3 h-3" /> {questCount} Misi
                          </span>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-foreground truncate">
                        {c.nameCoupon}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(c.codeCoupon);
                        setCopiedCode(c.codeCoupon);
                        setTimeout(() => setCopiedCode(null), 1800);
                      }}
                      className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-border bg-muted/60 hover:bg-muted text-xs font-mono font-bold text-foreground cursor-pointer"
                    >
                      <span>{c.codeCoupon}</span>
                      {copiedCode === c.codeCoupon ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                      )}
                    </button>
                  </div>

                  <div className="rounded-xl bg-muted/40 border border-border p-3 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Hadiah</span>
                      <span className="font-semibold text-foreground text-right">
                        {getCouponRewardSummary(c)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Diklaim</span>
                      <span className="font-mono font-semibold text-foreground tabular-nums">
                        {claimsCount}
                        {maxClaims > 0 ? ` / ${maxClaims}` : " driver"}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-muted-foreground">Berakhir</span>
                      <span className="font-medium text-foreground tabular-nums">
                        {formatDate(c.endDate)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="px-5 py-3 border-t border-border bg-muted/20 flex items-center justify-between gap-2">
                  <Link
                    href={`/coupons/${c.slug || c.codeCoupon}`}
                    target="_blank"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-primary hover:underline"
                  >
                    <span>Lihat Halaman</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </Link>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => openEditModal(c)}
                      aria-label={`Edit kupon ${c.nameCoupon}`}
                      className="p-2 rounded-lg border border-border bg-background hover:bg-accent text-foreground cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    {status !== "history" && (
                      <button
                        type="button"
                        onClick={() => handleCloseCoupon(c._id, c.nameCoupon)}
                        aria-label={`Tutup kupon ${c.nameCoupon}`}
                        className="p-2 rounded-lg border border-amber-500/30 bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 cursor-pointer"
                      >
                        <PowerOff className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDeleteCoupon(c._id, c.nameCoupon)}
                      aria-label={`Hapus kupon ${c.nameCoupon}`}
                      className="p-2 rounded-lg border border-destructive/30 bg-destructive/10 hover:bg-destructive/20 text-destructive cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-xs"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmitting) setIsModalOpen(false);
          }}
        >
          <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl border border-border bg-card text-card-foreground shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  {isEditMode ? "Edit Kupon Event" : "Buat Kupon Event Baru"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Atur jenis hadiah, peluang acak, kuota, dan misi syarat klaim.
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmitting}
                onClick={() => setIsModalOpen(false)}
                className="p-2 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex-1 overflow-y-auto p-6 space-y-6"
            >
              {/* 1. Informasi Dasar */}
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground block">
                      Nama Kupon *
                    </label>
                    <input
                      type="text"
                      required
                      value={formData.nameCoupon}
                      onChange={(e) =>
                        setFormData({ ...formData, nameCoupon: e.target.value })
                      }
                      placeholder="Contoh: Bonus Akhir Pekan Nismara"
                      className="w-full min-h-[42px] rounded-xl border border-input bg-background px-3.5 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground block">
                      Kode Kupon *
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        required
                        value={formData.codeCoupon}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            codeCoupon: e.target.value.toUpperCase().replace(/\s+/g, ""),
                          })
                        }
                        placeholder="NISMARA2026"
                        className="flex-1 min-h-[42px] rounded-xl border border-input bg-background px-3.5 py-2 text-sm font-mono uppercase text-foreground outline-none focus:ring-2 focus:ring-ring"
                      />
                      <button
                        type="button"
                        onClick={handleGenerateCode}
                        className="px-3 rounded-xl border border-border bg-muted hover:bg-accent text-foreground cursor-pointer"
                        title="Buat kode acak"
                      >
                        <Shuffle className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-foreground block">
                    Deskripsi Singkat (Opsional)
                  </label>
                  <textarea
                    rows={2}
                    value={formData.description}
                    onChange={(e) =>
                      setFormData({ ...formData, description: e.target.value })
                    }
                    placeholder="Keterangan singkat yang tampil di halaman detail kupon."
                    className="w-full rounded-xl border border-input bg-background px-3.5 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-foreground block">
                      Kuota Klaim (0 = Tak Terbatas)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={formData.maxClaims}
                      onChange={(e) =>
                        setFormData({
                          ...formData,
                          maxClaims: Math.max(0, Number(e.target.value || 0)),
                        })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-input bg-background px-3.5 py-2 text-sm font-mono tabular-nums text-foreground outline-none focus:ring-2 focus:ring-ring"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="text-xs font-semibold text-foreground block">
                      Batas Berakhir (WIB) *
                    </label>
                    <input
                      type="datetime-local"
                      required
                      value={formData.endDate}
                      onChange={(e) =>
                        setFormData({ ...formData, endDate: e.target.value })
                      }
                      className="w-full min-h-[42px] rounded-xl border border-input bg-background px-3.5 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring [color-scheme:dark]"
                    />
                  </div>
                </div>

                {/* Scheduled Toggle */}
                <div className="rounded-xl border border-border bg-muted/30 p-4 space-y-3">
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={formData.isScheduled}
                      onChange={(e) =>
                        setFormData({ ...formData, isScheduled: e.target.checked })
                      }
                      className="w-4 h-4 accent-primary rounded"
                    />
                    <span className="text-xs font-semibold text-foreground">
                      Jadwalkan Waktu Mulai (Scheduled Coupon)
                    </span>
                  </label>
                  {formData.isScheduled && (
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-muted-foreground block">
                        Waktu Mulai (WIB) *
                      </label>
                      <input
                        type="datetime-local"
                        required={formData.isScheduled}
                        value={formData.startDate}
                        onChange={(e) =>
                          setFormData({ ...formData, startDate: e.target.value })
                        }
                        className="w-full min-h-[40px] rounded-xl border border-input bg-background px-3.5 py-2 text-sm text-foreground [color-scheme:dark]"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* 2. Mode Hadiah */}
              <div className="space-y-3 border-t border-border pt-5">
                <p className="text-sm font-bold text-foreground">
                  Konfigurasi Hadiah Kupon
                </p>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      ["NC", "Nismara Coin", Coins],
                      ["PENALTY_TICKET", "Tiket Safebox", ShieldCheck],
                      ["VOUCHER", "Voucher Acak", Ticket],
                      ["REWARD_POOL", "Loot Pool", Gift],
                    ] as const
                  ).map(([t, label, Icon]) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setFormData({ ...formData, type: t })}
                      className={`min-h-[48px] p-2.5 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
                        formData.type === t
                          ? "bg-primary/15 border-primary text-primary"
                          : "bg-background border-border text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>

                {(formData.type === "NC" || formData.type === "PENALTY_TICKET") && (
                  <div className="grid grid-cols-2 gap-4 rounded-xl border border-border bg-muted/20 p-4">
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-muted-foreground block">
                        Minimal ({formData.type === "NC" ? "NC" : "Tiket"})
                      </label>
                      <input
                        type="number"
                        min={formData.type === "NC" ? 0 : 1}
                        value={formData.minAmount}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            minAmount: Number(e.target.value || 0),
                          })
                        }
                        className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm font-mono tabular-nums text-foreground"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium text-muted-foreground block">
                        Maksimal ({formData.type === "NC" ? "NC" : "Tiket"})
                      </label>
                      <input
                        type="number"
                        min={formData.type === "NC" ? 0 : 1}
                        value={formData.maxAmount}
                        onChange={(e) =>
                          setFormData({
                            ...formData,
                            maxAmount: Number(e.target.value || 0),
                          })
                        }
                        className="w-full min-h-[40px] rounded-lg border border-input bg-card px-3 py-2 text-sm font-mono tabular-nums text-foreground"
                      />
                    </div>
                  </div>
                )}

                {formData.type === "VOUCHER" && (
                  <VoucherConfigEditor
                    value={formData.voucherConfig}
                    onChange={(next) =>
                      setFormData({ ...formData, voucherConfig: next })
                    }
                  />
                )}

                {formData.type === "REWARD_POOL" && (
                  <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-foreground">
                          Daftar Hadiah di Loot Pool ({formData.rewardPool.length} item)
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Setiap driver yang klaim akan mendapatkan 1 hadiah acak sesuai bobot peluang.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={addPoolItem}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/15 border border-primary/30 text-primary text-xs font-semibold hover:bg-primary/25 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Tambah Hadiah
                      </button>
                    </div>

                    <div className="space-y-3">
                      {formData.rewardPool.map((item, idx) => {
                        const chance =
                          totalPoolWeight > 0
                            ? ((Math.max(0, Number(item.weight || 0)) / totalPoolWeight) * 100).toFixed(1)
                            : "0";
                        return (
                          <div
                            key={item.id || idx}
                            className="rounded-xl border border-border bg-card p-3.5 space-y-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="text-xs font-bold text-foreground">
                                Hadiah #{idx + 1} ({chance}%) — {formatPoolItemSummary(item)}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    rewardPool: prev.rewardPool.filter((_, i) => i !== idx),
                                  }))
                                }
                                className="p-1.5 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                              <div className="space-y-1">
                                <label className="text-[11px] text-muted-foreground block">
                                  Jenis Item
                                </label>
                                <select
                                  value={item.rewardType}
                                  onChange={(e) => {
                                    const rt = e.target.value as CouponRewardPoolItem["rewardType"];
                                    updatePoolItem(idx, {
                                      rewardType: rt,
                                      voucher:
                                        rt === "VOUCHER"
                                          ? item.voucher || createDefaultVoucherConfig("NC_BOOSTER")
                                          : undefined,
                                      minAmount:
                                        rt === "NC" ? 5000 : rt === "FUEL" ? 200 : rt === "PENALTY_TICKET" ? 1 : 0,
                                      maxAmount:
                                        rt === "NC" ? 15000 : rt === "FUEL" ? 500 : rt === "PENALTY_TICKET" ? 3 : 0,
                                    });
                                  }}
                                  className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                                >
                                  <option value="NC">Nismara Coin (NC)</option>
                                  <option value="FUEL">Bahan Bakar (Liter)</option>
                                  <option value="PENALTY_TICKET">Tiket Safebox</option>
                                  <option value="VOUCHER">Voucher Acak</option>
                                </select>
                              </div>

                              <div className="space-y-1">
                                <label className="text-[11px] text-muted-foreground block">
                                  Bobot Peluang ({chance}%)
                                </label>
                                <input
                                  type="number"
                                  min={1}
                                  value={item.weight}
                                  onChange={(e) =>
                                    updatePoolItem(idx, {
                                      weight: Math.max(1, Number(e.target.value || 1)),
                                    })
                                  }
                                  className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-mono tabular-nums text-foreground"
                                />
                              </div>

                              <div className="space-y-1">
                                <label className="text-[11px] text-muted-foreground block">
                                  Label Tampilan (Opsional)
                                </label>
                                <input
                                  type="text"
                                  value={item.label || ""}
                                  onChange={(e) =>
                                    updatePoolItem(idx, { label: e.target.value })
                                  }
                                  placeholder="Otomatis jika kosong"
                                  className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                                />
                              </div>
                            </div>

                            {item.rewardType === "VOUCHER" ? (
                              <VoucherConfigEditor
                                compact
                                value={item.voucher || createDefaultVoucherConfig("NC_BOOSTER")}
                                onChange={(nextV) => updatePoolItem(idx, { voucher: nextV })}
                              />
                            ) : (
                              <div className="grid grid-cols-2 gap-2.5">
                                <div className="space-y-1">
                                  <label className="text-[11px] text-muted-foreground block">
                                    Min ({item.rewardType === "NC" ? "NC" : item.rewardType === "FUEL" ? "Liter" : "Tiket"})
                                  </label>
                                  <input
                                    type="number"
                                    min={item.rewardType === "PENALTY_TICKET" ? 1 : 0}
                                    value={item.minAmount ?? 0}
                                    onChange={(e) =>
                                      updatePoolItem(idx, {
                                        minAmount: Number(e.target.value || 0),
                                      })
                                    }
                                    className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-mono tabular-nums text-foreground"
                                  />
                                </div>
                                <div className="space-y-1">
                                  <label className="text-[11px] text-muted-foreground block">
                                    Max ({item.rewardType === "NC" ? "NC" : item.rewardType === "FUEL" ? "Liter" : "Tiket"})
                                  </label>
                                  <input
                                    type="number"
                                    min={item.rewardType === "PENALTY_TICKET" ? 1 : 0}
                                    value={item.maxAmount ?? 0}
                                    onChange={(e) =>
                                      updatePoolItem(idx, {
                                        maxAmount: Number(e.target.value || 0),
                                      })
                                    }
                                    className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-mono tabular-nums text-foreground"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* 3. Misi Syarat Klaim (Opsional) */}
              <div className="space-y-3 border-t border-border pt-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-bold text-foreground flex items-center gap-1.5">
                      <Target className="w-4 h-4 text-sky-500" />
                      <span>Misi Syarat Klaim (Opsional)</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Jika aktif, driver harus menyelesaikan semua misi selama periode kupon sebelum bisa klaim.
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={formData.enableQuests}
                    onClick={() => {
                      const nextEnabled = !formData.enableQuests;
                      setFormData((prev) => ({
                        ...prev,
                        enableQuests: nextEnabled,
                        quests:
                          nextEnabled && prev.quests.length === 0
                            ? [
                                {
                                  questId: `q_${Date.now()}`,
                                  title: "Selesaikan 2 Pengiriman",
                                  description: "",
                                  type: "TOTAL_JOBS",
                                  target: 2,
                                },
                              ]
                            : prev.quests,
                      }));
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                      formData.enableQuests ? "bg-sky-500" : "bg-muted"
                    }`}
                  >
                    <span
                      className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                        formData.enableQuests ? "translate-x-6" : "translate-x-1"
                      }`}
                    />
                  </button>
                </div>

                {formData.enableQuests && (
                  <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-foreground">
                        Daftar Misi ({formData.quests.length})
                      </span>
                      <button
                        type="button"
                        onClick={addQuestItem}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500/15 border border-sky-500/30 text-sky-600 dark:text-sky-400 text-xs font-semibold hover:bg-sky-500/25 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" /> Tambah Misi
                      </button>
                    </div>

                    {formData.quests.map((q, idx) => (
                      <div
                        key={q.questId || idx}
                        className="rounded-xl border border-border bg-card p-3.5 space-y-2.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-foreground">
                            Misi #{idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setFormData((prev) => ({
                                ...prev,
                                quests: prev.quests.filter((_, i) => i !== idx),
                              }))
                            }
                            className="p-1 rounded-md text-muted-foreground hover:text-destructive cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                          <div className="space-y-1">
                            <label className="text-[11px] text-muted-foreground block">
                              Jenis Misi
                            </label>
                            <select
                              value={q.type}
                              onChange={(e) =>
                                updateQuestItem(idx, {
                                  type: e.target.value as CouponQuestType,
                                })
                              }
                              className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                            >
                              {(
                                Object.keys(COUPON_QUEST_TYPE_LABELS) as CouponQuestType[]
                              ).map((qt) => (
                                <option key={qt} value={qt} className="bg-card">
                                  {COUPON_QUEST_TYPE_LABELS[qt]}
                                </option>
                              ))}
                            </select>
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] text-muted-foreground block">
                              Judul Misi
                            </label>
                            <input
                              type="text"
                              required
                              value={q.title}
                              onChange={(e) =>
                                updateQuestItem(idx, { title: e.target.value })
                              }
                              className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                            />
                          </div>

                          <div className="space-y-1">
                            <label className="text-[11px] text-muted-foreground block">
                              Target ({q.type === "TOTAL_KM" ? "km" : "job"})
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={q.target}
                              onChange={(e) =>
                                updateQuestItem(idx, {
                                  target: Math.max(1, Number(e.target.value || 1)),
                                })
                              }
                              className="w-full min-h-[38px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-mono tabular-nums text-foreground"
                            />
                          </div>
                        </div>

                        {q.type === "LONG_HAUL" && (
                          <div className="space-y-1">
                            <label className="text-[11px] text-muted-foreground block">
                              Minimal Jarak per Trip (km)
                            </label>
                            <input
                              type="number"
                              min={50}
                              value={q.minDistanceKm || 500}
                              onChange={(e) =>
                                updateQuestItem(idx, {
                                  minDistanceKm: Math.max(50, Number(e.target.value || 500)),
                                })
                              }
                              className="w-full sm:w-48 min-h-[36px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-mono tabular-nums text-foreground"
                            />
                          </div>
                        )}

                        {q.type === "HEAVY_CARGO" && (
                          <div className="space-y-1">
                            <label className="text-[11px] text-muted-foreground block">
                              Minimal Berat Muatan (ton)
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={q.minCargoMass || 20}
                              onChange={(e) =>
                                updateQuestItem(idx, {
                                  minCargoMass: Math.max(1, Number(e.target.value || 20)),
                                })
                              }
                              className="w-full sm:w-48 min-h-[36px] rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs font-mono tabular-nums text-foreground"
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 4. Banner Upload (Deferred) */}
              <div className="space-y-2 border-t border-border pt-5">
                <label className="text-xs font-semibold text-foreground block">
                  Gambar Banner (Opsional)
                </label>
                {bannerPreview ? (
                  <div className="relative h-36 rounded-xl overflow-hidden border border-border">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={bannerPreview}
                      alt="Preview banner kupon"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setBannerFile(null);
                        setBannerPreview(null);
                        setFormData({ ...formData, imageUrl: "" });
                      }}
                      className="absolute top-2.5 right-2.5 px-3 py-1.5 rounded-lg bg-destructive text-destructive-foreground text-xs font-semibold cursor-pointer"
                    >
                      Hapus
                    </button>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-border hover:border-primary/50 bg-muted/20 p-5 cursor-pointer transition-colors">
                    <Upload className="w-5 h-5 text-muted-foreground" />
                    <span className="text-xs font-semibold text-foreground">
                      Pilih gambar banner kupon
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      PNG, JPG, WebP (Maks. 3 MB / Nismara+ 5 MB)
                    </span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleBannerSelect}
                      className="hidden"
                    />
                  </label>
                )}
              </div>

              {/* Submit Actions */}
              <div className="flex flex-col sm:flex-row gap-2.5 pt-4 border-t border-border">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 min-h-[44px] rounded-xl bg-primary text-primary-foreground px-5 py-2.5 text-sm font-semibold inline-flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : isEditMode ? (
                    <span>Simpan Perubahan Kupon</span>
                  ) : (
                    <span>Terbitkan Kupon Sekarang</span>
                  )}
                </button>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setIsModalOpen(false)}
                  className="min-h-[44px] px-5 py-2.5 rounded-xl border border-border bg-background hover:bg-accent text-sm font-medium text-foreground cursor-pointer"
                >
                  Batal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
