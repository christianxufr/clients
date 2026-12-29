import { ThemeTypes } from "@bitwarden/common/platform/enums";

import { mockI18n } from "../lit-stories/mock-data";
import { ButtonRow } from "../rows/button-row";
import { selectedCollection } from "../signals/selected-collection";

import { NotificationButtonRow } from "./button-row";

jest.mock("lit", () => ({
  html: jest.fn((_strings: TemplateStringsArray, ...values: any[]) => values),
}));
jest.mock("../icons", () => ({
  Business: jest.fn(),
  Family: jest.fn(),
  Folder: jest.fn(),
  User: jest.fn(),
  CollectionShared: jest.fn(),
}));
jest.mock("../rows/button-row", () => ({ ButtonRow: jest.fn() }));
jest.mock("../signals/selected-folder", () => ({
  selectedFolder: { get: jest.fn(() => "0"), set: jest.fn() },
}));
jest.mock("../signals/selected-vault", () => ({
  selectedVault: { get: jest.fn(() => "0"), set: jest.fn() },
}));
jest.mock("../signals/selected-collection", () => ({
  selectedCollection: { get: jest.fn(() => "0"), set: jest.fn() },
}));

describe("NotificationButtonRow", () => {
  const defaultProps = {
    i18n: mockI18n,
    primaryButton: {
      text: "Save",
      handlePrimaryButtonClick: jest.fn(),
    },
    personalVaultIsAllowed: true,
    theme: ThemeTypes.Light,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe("folder options", () => {
    it("marks the No Folder option as default when its id is an empty string", () => {
      const folders = [
        { id: "folder-uuid", name: "Alpha" },
        { id: "", name: "No Folder" },
      ];

      NotificationButtonRow({ ...defaultProps, folders });

      const { selectButtons } = (ButtonRow as jest.Mock).mock.calls[0][0];
      const folderSelectButton = selectButtons.find((b: any) => b.id === "folder");
      const noFolderOption = folderSelectButton.options.find((o: any) => o.text === "No Folder");

      expect(noFolderOption.default).toBe(true);
      expect(noFolderOption.value).toBe("0");
    });

    it("does not mark real folders as default", () => {
      const folders = [
        { id: "folder-uuid", name: "Alpha" },
        { id: "", name: "No Folder" },
      ];

      NotificationButtonRow({ ...defaultProps, folders });

      const { selectButtons } = (ButtonRow as jest.Mock).mock.calls[0][0];
      const folderSelectButton = selectButtons.find((b: any) => b.id === "folder");
      const alphaOption = folderSelectButton.options.find((o: any) => o.text === "Alpha");

      expect(alphaOption.default).toBe(false);
      expect(alphaOption.value).toBe("folder-uuid");
    });
  });

  describe("vault options", () => {
    it("does not render the vault dropdown when organizations are empty", () => {
      NotificationButtonRow({ ...defaultProps, organizations: [] });

      const { selectButtons } = (ButtonRow as jest.Mock).mock.calls[0][0];
      expect(
        selectButtons.find((dropdown: { id: string }) => dropdown.id === "organization"),
      ).toBeUndefined();
    });
  });

  describe("collection options", () => {
    it("prepends a localized None option marked default when multiple collections exist and signal is 0", () => {
      (selectedCollection.get as jest.Mock).mockReturnValue("0");
      NotificationButtonRow({
        ...defaultProps,
        i18n: { ...mockI18n, none: "None" },
        collections: [
          { id: "col-1", name: "Shared", organizationId: "org-1" },
          { id: "col-2", name: "Bills", organizationId: "org-1" },
        ],
      });

      const { selectButtons } = (ButtonRow as jest.Mock).mock.calls[0][0];
      const collectionSelectButton = selectButtons.find(
        (dropdown: { id: string }) => dropdown.id === "collection",
      );

      expect(
        collectionSelectButton.options.map((o: { text: string; value: string }) => ({
          text: o.text,
          value: o.value,
        })),
      ).toEqual([
        { text: "None", value: "0" },
        { text: "Shared", value: "col-1" },
        { text: "Bills", value: "col-2" },
      ]);
      expect(collectionSelectButton.options[0].default).toBe(true);
      expect(collectionSelectButton.options[1].default).toBe(false);
    });

    it("marks the matching collection option as default when signal holds a collection id", () => {
      (selectedCollection.get as jest.Mock).mockReturnValue("col-2");
      NotificationButtonRow({
        ...defaultProps,
        i18n: { ...mockI18n, none: "None" },
        collections: [
          { id: "col-1", name: "Shared", organizationId: "org-1" },
          { id: "col-2", name: "Bills", organizationId: "org-1" },
        ],
      });

      const { selectButtons } = (ButtonRow as jest.Mock).mock.calls[0][0];
      const collectionSelectButton = selectButtons.find(
        (dropdown: { id: string }) => dropdown.id === "collection",
      );

      expect(collectionSelectButton.options[0].default).toBe(false);
      expect(collectionSelectButton.options[2].default).toBe(true);
    });

    it("auto-selects and hides the dropdown when only one writable collection exists", () => {
      (selectedCollection.get as jest.Mock).mockReturnValue("0");
      NotificationButtonRow({
        ...defaultProps,
        i18n: { ...mockI18n, none: "None" },
        collections: [{ id: "col-1", name: "Only", organizationId: "org-1" }],
      });

      const { selectButtons } = (ButtonRow as jest.Mock).mock.calls[0][0];
      expect(
        selectButtons.find((dropdown: { id: string }) => dropdown.id === "collection"),
      ).toBeUndefined();
      expect(selectedCollection.set).toHaveBeenCalledWith("col-1");
    });
  });
});
