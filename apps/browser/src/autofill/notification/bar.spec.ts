import { mock } from "jest-mock-extended";

import { postWindowMessage } from "../spec/testing-utils";

import { NotificationBarWindowMessage } from "./abstractions/notification-bar";
import "./bar";

jest.mock("lit", () => ({ render: jest.fn() }));
jest.mock("@lit-labs/signals", () => ({
  signal: jest.fn((testValue) => {
    let value = testValue;
    return {
      get: (): typeof testValue => value,
      set: jest.fn((nextValue: typeof testValue) => {
        value = nextValue;
      }),
    };
  }),
}));
jest.mock("../content/components/notification/container", () => ({
  NotificationContainer: jest.fn(),
}));

describe("NotificationBar iframe handleWindowMessage security", () => {
  const trustedOrigin = "http://localhost";
  const maliciousOrigin = "https://malicious.com";

  const createMessage = (
    overrides: Partial<NotificationBarWindowMessage> = {},
  ): NotificationBarWindowMessage => ({
    command: "initNotificationBar",
    ...overrides,
  });

  beforeEach(() => {
    Object.defineProperty(globalThis, "location", {
      value: {
        href: `${trustedOrigin}/bar.html?parentOrigin=${encodeURIComponent(trustedOrigin)}`,
        search: `?parentOrigin=${encodeURIComponent(trustedOrigin)}`,
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, "parent", {
      value: globalThis.window,
      writable: true,
      configurable: true,
    });
    jest.spyOn(globalThis.window, "postMessage").mockImplementation();
    globalThis.dispatchEvent(new Event("load"));
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    {
      description: "not from parent window",
      message: () => createMessage(),
      origin: trustedOrigin,
      source: () => mock<Window>(),
    },
    {
      description: "with mismatched origin",
      message: () => createMessage(),
      origin: maliciousOrigin,
      source: () => globalThis.parent,
    },
    {
      description: "without command field",
      message: () => ({}),
      origin: trustedOrigin,
      source: () => globalThis.parent,
    },
    {
      description: "initNotificationBar with mismatched parentOrigin",
      message: () => createMessage({ parentOrigin: maliciousOrigin }),
      origin: trustedOrigin,
      source: () => globalThis.parent,
    },
    {
      description: "when windowMessageOrigin is not set",
      message: () => createMessage(),
      origin: "different-origin",
      source: () => globalThis.parent,
      resetOrigin: true,
    },
    {
      description: "with null source",
      message: () => createMessage(),
      origin: trustedOrigin,
      source: (): null => null,
    },
    {
      description: "with unknown command",
      message: () => createMessage({ command: "unknownCommand" }),
      origin: trustedOrigin,
      source: () => globalThis.parent,
    },
  ])("should reject messages $description", ({ message, origin, source, resetOrigin }) => {
    if (resetOrigin) {
      Object.defineProperty(globalThis, "location", {
        value: { search: "" },
        writable: true,
        configurable: true,
      });
    }
    const spy = jest.spyOn(globalThis.parent, "postMessage").mockImplementation();
    postWindowMessage(message(), origin, source());
    expect(spy).not.toHaveBeenCalled();
  });

  it("should accept and handle valid trusted messages", () => {
    const spy = jest.spyOn(globalThis.parent, "postMessage").mockImplementation();
    spy.mockClear();

    const validMessage = createMessage({
      parentOrigin: trustedOrigin,
      initData: {
        type: "change",
        isVaultLocked: false,
        removeIndividualVault: false,
        importType: null,
        launchTimestamp: Date.now(),
      },
    });
    postWindowMessage(validMessage, trustedOrigin, globalThis.parent);
    expect(validMessage.command).toBe("initNotificationBar");
    expect(validMessage.parentOrigin).toBe(trustedOrigin);
    expect(validMessage.initData).toBeDefined();
  });
});

describe("NotificationBar default owner, org switching, and save handling", () => {
  const trustedOrigin = "http://localhost";
  let sendMessageMock: jest.Mock;
  let lastContainerProps: Record<string, unknown>;
  let NotificationContainerMock: jest.Mock;
  let selectedVault: { get: () => string; set: (value: string) => void };
  let selectedCollection: { get: () => string; set: (value: string) => void };
  let flushPromises: () => Promise<void>;
  let postMsg: typeof postWindowMessage;
  let addedListeners: Array<{ type: string; listener: EventListenerOrEventListenerObject }>;
  let addEventListenerSpy: jest.SpyInstance;

  function createDeferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
      resolve = res;
      reject = rej;
    });
    return { promise, resolve, reject };
  }

  function setupChromeMessages(options: {
    orgs?: Array<{ id: string; name: string; enforcesOwnershipPolicy?: boolean }>;
    defaultOwner?: { organizationId: string | null; collectionId: string | null };
    collectionsByOrg?: Record<
      string,
      Array<{
        id: string;
        name: string;
        organizationId: string;
        isDefaultCollection?: boolean;
      }>
    >;
    onGetCollections?: (orgId: string, callback: (res: unknown) => void) => void;
  }) {
    const orgs = options.orgs ?? [
      { id: "org-z", name: "Zebra Org" },
      { id: "org-a", name: "Alpha Org" },
    ];
    const defaultOwner = options.defaultOwner ?? { organizationId: null, collectionId: null };
    const collectionsByOrg = options.collectionsByOrg ?? {};

    sendMessageMock = jest.fn(
      (msg: { command: string; orgId?: string }, cb?: (res: unknown) => void) => {
        if (!cb) {
          return;
        }
        switch (msg.command) {
          case "bgGetOrgData":
            cb(orgs);
            break;
          case "bgGetFolderData":
            cb([]);
            break;
          case "bgGetDecryptedCiphers":
            cb([]);
            break;
          case "bgGetDefaultItemOwner":
            cb(defaultOwner);
            break;
          case "bgGetCollectionData":
            if (options.onGetCollections) {
              options.onGetCollections(msg.orgId ?? "", cb);
            } else {
              cb(collectionsByOrg[msg.orgId ?? ""] ?? []);
            }
            break;
          default:
            cb(undefined);
        }
      },
    );
    (chrome.runtime.sendMessage as jest.Mock).mockImplementation(sendMessageMock);
    (chrome.i18n.getMessage as jest.Mock).mockImplementation((key: string) =>
      key === "none" ? "None" : key,
    );
  }

  async function initBar(removeIndividualVault = false) {
    postMsg(
      {
        command: "initNotificationBar",
        parentOrigin: trustedOrigin,
        initData: {
          type: "add",
          isVaultLocked: false,
          removeIndividualVault,
          importType: null,
          launchTimestamp: Date.now(),
        },
      },
      trustedOrigin,
      globalThis.parent,
    );
    await flushPromises();
    expect(sendMessageMock).toHaveBeenCalled();
    const calls = NotificationContainerMock.mock.calls;
    lastContainerProps = calls[calls.length - 1][0];
  }

  beforeEach(() => {
    jest.clearAllMocks();
    jest.resetModules();
    addedListeners = [];
    const origAdd = globalThis.addEventListener.bind(globalThis);
    addEventListenerSpy = jest
      .spyOn(globalThis, "addEventListener")
      .mockImplementation((type, listener, options) => {
        addedListeners.push({ type, listener });
        origAdd(type, listener, options);
      });
    Object.defineProperty(globalThis, "location", {
      value: {
        href: `${trustedOrigin}/bar.html?parentOrigin=${encodeURIComponent(trustedOrigin)}`,
        search: `?parentOrigin=${encodeURIComponent(trustedOrigin)}`,
      },
      writable: true,
      configurable: true,
    });
    Object.defineProperty(globalThis, "parent", {
      value: globalThis.window,
      writable: true,
      configurable: true,
    });
    jest.spyOn(globalThis.window, "postMessage").mockImplementation();
    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const containerMod = require("../content/components/notification/container");
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      selectedVault = require("../content/components/signals/selected-vault").selectedVault;
      selectedCollection =
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require("../content/components/signals/selected-collection").selectedCollection;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const utilsMod = require("../spec/testing-utils");
      flushPromises = utilsMod.flushPromises;
      postMsg = utilsMod.postWindowMessage;
      NotificationContainerMock = containerMod.NotificationContainer;
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      require("./bar");
    });
    selectedVault.set("0");
    selectedCollection.set("0");
    globalThis.dispatchEvent(new Event("load"));
  });

  afterEach(() => {
    for (const { type, listener } of addedListeners) {
      globalThis.removeEventListener(type, listener);
    }
    addEventListenerSpy.mockRestore();
  });

  it("applies saved default owner and collection and localizes none i18n key", async () => {
    setupChromeMessages({
      defaultOwner: { organizationId: "org-z", collectionId: "col-2" },
      collectionsByOrg: {
        "org-z": [
          { id: "col-1", name: "Shared", organizationId: "org-z", isDefaultCollection: false },
          { id: "col-2", name: "Bills", organizationId: "org-z", isDefaultCollection: false },
        ],
      },
    });

    await initBar(false);

    expect(selectedVault.get()).toBe("org-z");
    expect(selectedCollection.get()).toBe("col-2");
    expect((lastContainerProps.i18n as Record<string, string>).none).toBe("None");
    expect(
      (lastContainerProps.organizations as Array<{ name: string }>).map((o) => o.name),
    ).toEqual(["Alpha Org", "Zebra Org"]);
  });

  it("sorts orgs by name for policy fallback and selects DefaultUserCollection when multiple writable collections exist", async () => {
    setupChromeMessages({
      defaultOwner: { organizationId: null, collectionId: null },
      collectionsByOrg: {
        "org-a": [
          { id: "col-shared", name: "Shared", organizationId: "org-a", isDefaultCollection: false },
          {
            id: "col-default",
            name: "My items",
            organizationId: "org-a",
            isDefaultCollection: true,
          },
        ],
      },
    });

    await initBar(true);

    expect(selectedVault.get()).toBe("org-a");
    expect(selectedCollection.get()).toBe("col-default");
  });

  it("prioritizes policy-enforcing Zebra org over saved non-policy Alpha org and gates DefaultUserCollection to policy orgs", async () => {
    setupChromeMessages({
      orgs: [
        { id: "org-alpha", name: "Alpha Org", enforcesOwnershipPolicy: false },
        { id: "org-zebra", name: "Zebra Org", enforcesOwnershipPolicy: true },
      ],
      defaultOwner: { organizationId: "org-alpha", collectionId: "col-alpha-shared" },
      collectionsByOrg: {
        "org-alpha": [
          {
            id: "col-alpha-default",
            name: "My items",
            organizationId: "org-alpha",
            isDefaultCollection: true,
          },
          {
            id: "col-alpha-shared",
            name: "Alpha Shared",
            organizationId: "org-alpha",
            isDefaultCollection: false,
          },
        ],
        "org-zebra": [
          {
            id: "col-zebra-shared",
            name: "Zebra Shared",
            organizationId: "org-zebra",
            isDefaultCollection: false,
          },
          {
            id: "col-zebra-default",
            name: "My items",
            organizationId: "org-zebra",
            isDefaultCollection: true,
          },
        ],
      },
    });

    await initBar(true);

    expect(selectedVault.get()).toBe("org-zebra");
    expect(selectedCollection.get()).toBe("col-zebra-default");

    const handleVaultChange = lastContainerProps.handleVaultChange as (orgId: string) => void;
    selectedVault.set("org-alpha");
    handleVaultChange("org-alpha");
    await flushPromises();

    // Non-policy Alpha keeps its saved collection when switched to explicitly.
    expect(selectedCollection.get()).toBe("col-alpha-shared");
  });

  it("does not fall back to DefaultUserCollection when switching to a non-policy org with no saved collection", async () => {
    setupChromeMessages({
      orgs: [
        { id: "org-alpha", name: "Alpha Org", enforcesOwnershipPolicy: false },
        { id: "org-zebra", name: "Zebra Org", enforcesOwnershipPolicy: true },
      ],
      defaultOwner: { organizationId: null, collectionId: null },
      collectionsByOrg: {
        "org-alpha": [
          {
            id: "col-alpha-default",
            name: "My items",
            organizationId: "org-alpha",
            isDefaultCollection: true,
          },
          {
            id: "col-alpha-shared",
            name: "Alpha Shared",
            organizationId: "org-alpha",
            isDefaultCollection: false,
          },
        ],
        "org-zebra": [
          {
            id: "col-zebra-default",
            name: "My items",
            organizationId: "org-zebra",
            isDefaultCollection: true,
          },
          {
            id: "col-zebra-shared",
            name: "Zebra Shared",
            organizationId: "org-zebra",
            isDefaultCollection: false,
          },
        ],
      },
    });

    await initBar(true);
    expect(selectedVault.get()).toBe("org-zebra");
    expect(selectedCollection.get()).toBe("col-zebra-default");

    const handleVaultChange = lastContainerProps.handleVaultChange as (orgId: string) => void;
    selectedVault.set("org-alpha");
    handleVaultChange("org-alpha");
    await flushPromises();

    expect(selectedCollection.get()).toBe("0");
  });

  it("resets selectedCollection synchronously on vault change and ignores stale async responses", async () => {
    const firstFetch =
      createDeferred<Array<{ id: string; name: string; organizationId: string }>>();
    const secondFetch =
      createDeferred<Array<{ id: string; name: string; organizationId: string }>>();
    let fetchCount = 0;

    setupChromeMessages({
      defaultOwner: { organizationId: "org-a", collectionId: "col-a" },
      onGetCollections: (orgId, cb) => {
        if (fetchCount === 0) {
          fetchCount += 1;
          cb([
            { id: "col-a", name: "A1", organizationId: orgId },
            { id: "col-a2", name: "A2", organizationId: orgId },
          ]);
          return;
        }
        fetchCount += 1;
        const deferred = fetchCount === 2 ? firstFetch : secondFetch;
        void deferred.promise.then(cb);
      },
    });

    await initBar(false);
    expect(selectedCollection.get()).toBe("col-a");

    const handleVaultChange = lastContainerProps.handleVaultChange as (orgId: string) => void;
    selectedVault.set("org-z");
    handleVaultChange("org-z");
    expect(selectedCollection.get()).toBe("0");

    selectedVault.set("org-a");
    handleVaultChange("org-a");

    firstFetch.resolve([{ id: "stale-col", name: "Stale", organizationId: "org-z" }]);
    await flushPromises();
    expect(selectedCollection.get()).toBe("0");

    secondFetch.resolve([
      { id: "col-a", name: "A1", organizationId: "org-a" },
      { id: "col-a2", name: "A2", organizationId: "org-a" },
    ]);
    await flushPromises();
    expect(selectedCollection.get()).toBe("col-a");
  });

  it("forwards selected org and collection to popout on save, and omits collectionIds when collection is 0", async () => {
    setupChromeMessages({
      defaultOwner: { organizationId: "org-a", collectionId: "col-1" },
      collectionsByOrg: {
        "org-a": [
          { id: "col-1", name: "Shared", organizationId: "org-a" },
          { id: "col-2", name: "Bills", organizationId: "org-a" },
        ],
      },
    });

    await initBar(false);
    sendMessageMock.mockClear();

    const handleSaveAction = lastContainerProps.handleSaveAction as (e: Event) => void;
    handleSaveAction({ preventDefault: jest.fn() } as unknown as Event);

    expect(sendMessageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        command: "bgOpenAddEditVaultItemPopout",
        organizationId: "org-a",
        collectionIds: ["col-1"],
      }),
      expect.any(Function),
    );

    sendMessageMock.mockClear();
    selectedCollection.set("0");
    handleSaveAction({ preventDefault: jest.fn() } as unknown as Event);

    const popoutCall = sendMessageMock.mock.calls.find(
      ([msg]) => msg.command === "bgOpenAddEditVaultItemPopout",
    )?.[0];
    expect(popoutCall).toMatchObject({
      command: "bgOpenAddEditVaultItemPopout",
      organizationId: "org-a",
    });
    expect(popoutCall.collectionIds).toBeUndefined();
  });

  it("handles errors during vault change collection fetch without leaving a stale collection", async () => {
    let fetchCount = 0;
    setupChromeMessages({
      defaultOwner: { organizationId: "org-a", collectionId: "col-1" },
      onGetCollections: (orgId, cb) => {
        fetchCount += 1;
        if (fetchCount === 1) {
          cb([
            { id: "col-1", name: "Shared", organizationId: orgId },
            { id: "col-2", name: "Bills", organizationId: orgId },
          ]);
          return;
        }
        throw new Error("background unavailable");
      },
    });

    await initBar(false);
    expect(selectedCollection.get()).toBe("col-1");

    const handleVaultChange = lastContainerProps.handleVaultChange as (orgId: string) => void;
    selectedVault.set("org-z");
    handleVaultChange("org-z");
    await flushPromises();

    expect(selectedCollection.get()).toBe("0");
    const lastCallProps =
      NotificationContainerMock.mock.calls[NotificationContainerMock.mock.calls.length - 1][0];
    expect(lastCallProps.collections).toEqual([]);
  });
});
