export type DeliveryType = "NariNow 2H" | "Tiêu chuẩn";

export const NARINOW_FREE_SHIPPING_THRESHOLD = 90000;
export const STANDARD_FREE_SHIPPING_THRESHOLD = 249000;
export const DEFAULT_SHIPPING_FEE = 25000;

export function calculateShippingFee(subtotal: number, deliveryType: DeliveryType): number {
  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    return 0;
  }
  if (deliveryType === "NariNow 2H") {
    return subtotal >= NARINOW_FREE_SHIPPING_THRESHOLD ? 0 : DEFAULT_SHIPPING_FEE;
  }
  return subtotal >= STANDARD_FREE_SHIPPING_THRESHOLD ? 0 : DEFAULT_SHIPPING_FEE;
}

export function isEligibleForFreeShipping(subtotal: number, deliveryType: DeliveryType): boolean {
  if (!Number.isFinite(subtotal) || subtotal <= 0) {
    return false;
  }
  return calculateShippingFee(subtotal, deliveryType) === 0;
}

export interface NariNowBranchSummary {
  id: string;
  city: string;
  district?: string;
  supportsNowfree2h?: boolean;
}

export interface NariNowEligibilityResult {
  eligible: boolean;
  reason: "eligible" | "unknown" | "manual-address" | "no-branch-in-province" | "district-not-supported";
  matchedBranchId: string | null;
}

function normalizeProvinceToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .replace(/\b(tp\.?|thanh pho|tinh)\b/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function doesBranchMatchProvince(branchCity: string, provinceName: string): boolean {
  const a = normalizeProvinceToken(branchCity);
  const b = normalizeProvinceToken(provinceName);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

/**
 * Evaluates whether NariNow 2H express delivery can actually be fulfilled for
 * the selected shipping region given the store's active branches.
 */
export function evaluateNariNowEligibility(input: {
  province: string;
  district: string;
  manualAddressMode: boolean;
  branches: readonly NariNowBranchSummary[];
  isDistrictEligible: boolean;
  provinceHasAnyEligibleDistrict?: boolean;
}): NariNowEligibilityResult {
  if (input.manualAddressMode) {
    return { eligible: false, reason: "manual-address", matchedBranchId: null };
  }

  const trimmedProvince = input.province.trim();
  const trimmedDistrict = input.district.trim();
  const hasBranches = input.branches.length > 0;

  if (!trimmedProvince) {
    if (hasBranches && !input.branches.some((branch) => branch.supportsNowfree2h)) {
      return { eligible: false, reason: "no-branch-in-province", matchedBranchId: null };
    }
    return { eligible: true, reason: "unknown", matchedBranchId: null };
  }

  if (hasBranches) {
    const matched2hBranch =
      input.branches.find(
        (branch) =>
          branch.supportsNowfree2h === true && doesBranchMatchProvince(branch.city, trimmedProvince),
      ) ?? null;

    if (!matched2hBranch) {
      return { eligible: false, reason: "no-branch-in-province", matchedBranchId: null };
    }

    if (trimmedDistrict) {
      if (!input.isDistrictEligible) {
        return {
          eligible: false,
          reason: "district-not-supported",
          matchedBranchId: matched2hBranch.id,
        };
      }
      return { eligible: true, reason: "eligible", matchedBranchId: matched2hBranch.id };
    }

    if (input.provinceHasAnyEligibleDistrict === false) {
      return {
        eligible: false,
        reason: "district-not-supported",
        matchedBranchId: matched2hBranch.id,
      };
    }

    return { eligible: true, reason: "unknown", matchedBranchId: matched2hBranch.id };
  }

  if (trimmedDistrict) {
    return input.isDistrictEligible
      ? { eligible: true, reason: "eligible", matchedBranchId: null }
      : { eligible: false, reason: "district-not-supported", matchedBranchId: null };
  }

  if (input.provinceHasAnyEligibleDistrict === false) {
    return { eligible: false, reason: "district-not-supported", matchedBranchId: null };
  }

  return { eligible: true, reason: "unknown", matchedBranchId: null };
}
