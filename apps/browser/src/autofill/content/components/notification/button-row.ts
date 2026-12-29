import { html } from "lit";

import { ProductTierType } from "@bitwarden/common/billing/enums";
import { Theme } from "@bitwarden/common/platform/enums";

import {
  CollectionView,
  defaultNoneSelectValue,
  FolderView,
  I18n,
  Option,
  OrgView,
} from "../common-types";
import { Business, Family, Folder, User, CollectionShared } from "../icons";
import { ButtonRow } from "../rows/button-row";
import { selectedCollection as selectedCollectionSignal } from "../signals/selected-collection";
import { selectedFolder as selectedFolderSignal } from "../signals/selected-folder";
import { selectedVault as selectedVaultSignal } from "../signals/selected-vault";

function getVaultIconByProductTier(productTierType?: ProductTierType): Option["icon"] {
  switch (productTierType) {
    case ProductTierType.Free:
    case ProductTierType.Families:
      return Family;
    case ProductTierType.Teams:
    case ProductTierType.Enterprise:
    case ProductTierType.TeamsStarter:
      return Business;
    default:
      return User;
  }
}

export type NotificationButtonRowProps = {
  collections?: CollectionView[];
  folders?: FolderView[];
  i18n: I18n;
  organizations?: OrgView[];
  primaryButton: {
    text: string;
    isLoading?: boolean;
    handlePrimaryButtonClick: (args: any) => void;
  };
  handleVaultChange?: (orgId: string) => void;
  personalVaultIsAllowed: boolean;
  theme: Theme;
};

export function NotificationButtonRow({
  collections,
  folders,
  i18n,
  organizations,
  primaryButton,
  handleVaultChange,
  personalVaultIsAllowed,
  theme,
}: NotificationButtonRowProps) {
  const currentSelectedVault = selectedVaultSignal.get();
  const currentSelectedCollection = selectedCollectionSignal.get();

  const currentUserVaultOption: Option = {
    icon: User,
    default: currentSelectedVault === defaultNoneSelectValue,
    text: i18n.myVault,
    value: defaultNoneSelectValue,
  };

  // Do not include user vault if disallowed by org policy
  const initialVaultOptions = [
    ...(personalVaultIsAllowed ? [currentUserVaultOption] : []),
  ] as Option[];

  const vaultOptions: Option[] = organizations?.length
    ? organizations.reduce((options, { id, name, productTierType }: OrgView) => {
        const icon = getVaultIconByProductTier(productTierType);
        return [
          ...options,
          {
            icon,
            text: name,
            value: id,
            default: currentSelectedVault === id,
          },
        ];
      }, initialVaultOptions)
    : initialVaultOptions;

  const folderOptions: Option[] = folders?.length
    ? folders.reduce<Option[]>(
        (options, { id, name }: FolderView) => [
          ...options,
          {
            icon: Folder,
            text: name,
            value: !id ? defaultNoneSelectValue : id,
            default: !id,
          },
        ],
        [],
      )
    : [];

  const rawCollectionOptions: Option[] = collections?.length
    ? collections.map(({ id, name }: CollectionView) => ({
        icon: CollectionShared,
        text: name,
        value: id,
        default: currentSelectedCollection === id,
      }))
    : [];

  const collectionOptions: Option[] =
    rawCollectionOptions.length > 1
      ? [
          {
            icon: CollectionShared,
            text: i18n.none,
            value: defaultNoneSelectValue,
            default:
              currentSelectedCollection === defaultNoneSelectValue ||
              !rawCollectionOptions.some((option) => option.default),
          },
          ...rawCollectionOptions,
        ]
      : rawCollectionOptions;

  if (vaultOptions.length === 1) {
    selectedVaultSignal?.set(vaultOptions[0].value);
  }

  if (collectionOptions.length === 1 && selectedCollectionSignal.get() === defaultNoneSelectValue) {
    selectedCollectionSignal?.set(collectionOptions[0].value);
  }

  return html`
    ${ButtonRow({
      theme,
      primaryButton,
      selectButtons: [
        ...(vaultOptions.length > 1
          ? [
              {
                id: "organization",
                label: i18n.vault,
                options: vaultOptions,
                selectedSignal: selectedVaultSignal,
                handleSelectionUpdate: handleVaultChange,
              },
            ]
          : []),
        ...(folderOptions.length > 1 && !collectionOptions.length
          ? [
              {
                id: "folder",
                label: i18n.folder,
                options: folderOptions,
                selectedSignal: selectedFolderSignal,
              },
            ]
          : []),
        ...(collectionOptions.length > 1
          ? [
              {
                id: "collection",
                label: i18n.collection,
                options: collectionOptions,
                selectedSignal: selectedCollectionSignal,
              },
            ]
          : []),
      ],
    })}
  `;
}
