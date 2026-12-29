import { TemplateResult } from "lit";

import type { CollectionType } from "@bitwarden/common/admin-console/models/collections";
import { ProductTierType } from "@bitwarden/common/billing/enums";
import { Theme } from "@bitwarden/common/platform/enums";

/** Sentinel value representing an unselected vault, folder, or collection dropdown option. */
export const defaultNoneSelectValue = "0";

export type I18n = {
  [key: string]: string;
};

export type IconProps = {
  color?: string;
  disabled?: boolean;
  theme: Theme;
  ariaHidden?: boolean;
};

export type Option = {
  default?: boolean;
  icon?: (props: IconProps) => TemplateResult;
  text?: string;
  value: any;
};

export type FolderView = {
  id: string;
  name: string;
};

export type OrgView = {
  id: string;
  name: string;
  productTierType?: ProductTierType;
  enforcesOwnershipPolicy?: boolean;
};

export type CollectionView = {
  id: string;
  name: string;
  organizationId: string;
  type?: CollectionType;
  isDefaultCollection?: boolean;
};
