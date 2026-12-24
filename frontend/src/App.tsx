import { FormEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  CalendarDays,
  ChevronDown,
  CircleHelp,
  Download,
  Filter,
  GripVertical,
  LayoutDashboard,
  Moon,
  MoreHorizontal,
  Plus,
  Search,
  Settings,
  Sun,
  Trash2,
  TrendingUp,
  Upload,
  WalletCards,
  X,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

type Summary = {
  balance: number;
  income: number;
  expense: number;
  savings: number;
  portfolio: number;
  portfolio_profit: number;
  portfolio_profit_percent: number;
};

type Transaction = {
  id: number;
  title: string;
  category: string;
  amount: number;
  kind: "income" | "expense" | "transfer";
  date: string;
  account_id?: number | null;
  bank_import_id?: number | null;
  transfer_group_id?: string | null;
  comment?: string;
  tags?: string;
  checked?: boolean;
};

type TransactionSavePayload = {
  title: string;
  category: string;
  amount: number;
  kind: Transaction["kind"];
  date: string;
  account_id: number | null;
  comment: string;
  tags: string;
  checked: boolean;
  apply_category_to_imports: boolean;
};

type TransferPayload = {
  from_account_id: number;
  to_account_id: number;
  amount: number;
  rate: number;
  date: string;
  debt_type: "none" | "debt" | "repayment";
  debt_account_id: number | null;
};

type Category = {
  id: number;
  name: string;
  parent_id: number | null;
  color: string;
};

type StatementImport = {
  id: number;
  file_name: string;
  imported_at: string;
  parsed: number;
  created: number;
  skipped: number;
};

type Asset = {
  id: number;
  symbol: string;
  name: string;
  quantity: number;
  avg_price: number;
  current_price: number;
  color: string;
};

type Account = {
  id: number;
  name: string;
  bank: string;
  account_type: string;
  balance: number;
  currency: string;
  color: string;
  icon: string;
  include_in_total: boolean;
  is_liquid: boolean;
  is_primary: boolean;
  archived: boolean;
  notes: string;
  sort_order: number;
};

type BrokerPortfolio = {
  fetched_at: string;
  accounts: { id: string; name: string; value_rub: number; yield_rub: number }[];
  positions: {
    account_id: string;
    account_name: string;
    instrument_id: string;
    instrument_type: string;
    quantity: number;
    current_price: number;
    average_price: number;
    market_value: number;
    currency: string;
    yield_rub: number;
  }[];
  total_value_rub: number;
  total_yield_rub: number;
  total_cost_rub: number;
};

const emptySummary: Summary = {
  balance: 0,
  income: 0,
  expense: 0,
  savings: 0,
  portfolio: 0,
  portfolio_profit: 0,
  portfolio_profit_percent: 0,
};

const accountColors = ["#8b5cf6", "#2563eb", "#0f9f8f", "#16a34a", "#eab308", "#f97316", "#ef4444", "#ec4899"];
const categoryColors = ["#8b5cf6", "#2563eb", "#0f9f8f", "#16a34a", "#eab308", "#f97316", "#ef4444", "#ec4899"];

const formatMoney = (value: number, currency = "RUB") =>
  new Intl.NumberFormat("ru-RU", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);

const evaluateAmountExpression = (value: string): number | null => {
  const expression = value.replace(/[\s\u00a0]/g, "").replace(/,/g, ".");
  if (!expression) return null;
  let position = 0;

  const parseNumber = (): number => {
    const match = expression.slice(position).match(/^(?:\d+(?:\.\d*)?|\.\d+)/);
    if (!match) throw new Error("Invalid amount expression");
    position += match[0].length;
    return Number(match[0]);
  };
  const parseFactor = (): number => {
    const sign = expression[position] === "-" ? -1 : 1;
    if (expression[position] === "-" || expression[position] === "+") position += 1;
    if (expression[position] === "(") {
      position += 1;
      const result = parseExpression();
      if (expression[position] !== ")") throw new Error("Invalid amount expression");
      position += 1;
      return sign * result;
    }
    return sign * parseNumber();
  };
  const parseTerm = (): number => {
    let result = parseFactor();
    while (expression[position] === "*" || expression[position] === "/") {
      const operator = expression[position];
      position += 1;
      const next = parseFactor();
      if (operator === "/" && next === 0) throw new Error("Division by zero");
      result = operator === "*" ? result * next : result / next;
    }
    return result;
  };
  const parseExpression = (): number => {
    let result = parseTerm();
    while (expression[position] === "+" || expression[position] === "-") {
      const operator = expression[position];
      position += 1;
      const next = parseTerm();
      result = operator === "+" ? result + next : result - next;
    }
    return result;
  };

  try {
    const result = parseExpression();
    return position === expression.length && Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
};

const dateKey = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const isUncategorizedTransaction = (transaction: Transaction) =>
  !transaction.category || transaction.category === "Без категории";

const accountGroup = (account: Account) => {
  const type = account.account_type.toLowerCase();
  if (type.includes("кредит")) return "Кредитные карты";
  if (type.includes("кредит") || type.includes("ипотек")) return "Кредиты и ипотека";
  if (type.includes("вклад") || type.includes("накоп")) return "Накопительные и вклады";
  if (type.includes("брокер") || type.includes("иис")) return "Брокерские и ИИС";
  if (type.includes("карта") || type.includes("счёт") || type.includes("счет")) return "Дебетовые и текущие";
  return "Прочие счета";
};

function App() {
  const [dark, setDark] = useState(true);
  const [summary, setSummary] = useState<Summary>(emptySummary);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [accountOrderError, setAccountOrderError] = useState("");
  const [draggedAccountId, setDraggedAccountId] = useState<number | null>(null);
  const [dragOverAccountId, setDragOverAccountId] = useState<number | null>(null);
  const [activeNav, setActiveNav] = useState("Обзор");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountSaveError, setAccountSaveError] = useState("");
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountColor, setAccountColor] = useState("#8b5cf6");
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [reconcileModalOpen, setReconcileModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [statementImports, setStatementImports] = useState<StatementImport[]>([]);
  const [statementImportsLoading, setStatementImportsLoading] = useState(false);
  const [statementStatus, setStatementStatus] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [transactionModalOpen, setTransactionModalOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [transactionSaveError, setTransactionSaveError] = useState("");
  const [transactionKind, setTransactionKind] = useState<Transaction["kind"]>("expense");
  const [transactionSaving, setTransactionSaving] = useState(false);
  const [transactionAmountInput, setTransactionAmountInput] = useState("");
  const [transferDebtType, setTransferDebtType] = useState<TransferPayload["debt_type"]>("none");
  const [pendingCategoryAssignment, setPendingCategoryAssignment] = useState<{ payload: TransactionSavePayload; title: string; category: string } | null>(null);
  const [transactionSearch, setTransactionSearch] = useState("");
  const [periodPreset, setPeriodPreset] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [kindFilter, setKindFilter] = useState("all");
  const [accountFilter, setAccountFilter] = useState("all");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [selectedTransactions, setSelectedTransactions] = useState<number[]>([]);
  const [operationPage, setOperationPage] = useState(1);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [categoryColor, setCategoryColor] = useState("#7c3aed");
  const [categoryParentId, setCategoryParentId] = useState("");
  const [categorySaveError, setCategorySaveError] = useState("");
  const [brokerConfigured, setBrokerConfigured] = useState(false);
  const [brokerTokenInput, setBrokerTokenInput] = useState("");
  const [brokerStatusError, setBrokerStatusError] = useState("");
  const [brokerTokenSaving, setBrokerTokenSaving] = useState(false);
  const [brokerTokenRemoving, setBrokerTokenRemoving] = useState(false);
  const [brokerCredentialUpdatedAt, setBrokerCredentialUpdatedAt] = useState<string | null>(null);
  const [brokerPortfolio, setBrokerPortfolio] = useState<BrokerPortfolio | null>(null);
  const [brokerPortfolioLoading, setBrokerPortfolioLoading] = useState(false);
  const [brokerPortfolioError, setBrokerPortfolioError] = useState("");
  const [brokerRefreshKey, setBrokerRefreshKey] = useState(0);
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const [backupError, setBackupError] = useState("");
  const backupFileInputRef = useRef<HTMLInputElement>(null);

  const sortedCategories = useMemo(() => {
    const collator = new Intl.Collator("ru", { sensitivity: "base" });
    const compareByName = (left: Category, right: Category) => collator.compare(left.name, right.name);
    const parents = categories.filter((category) => !category.parent_id).sort(compareByName);
    const ordered = parents.flatMap((parent) => [
      parent,
      ...categories.filter((category) => category.parent_id === parent.id).sort(compareByName),
    ]);
    const orderedIds = new Set(ordered.map((category) => category.id));
    return [
      ...ordered,
      ...categories.filter((category) => !orderedIds.has(category.id)).sort(compareByName),
    ];
  }, [categories]);
  const categoryByName = useMemo(
    () => new Map(categories.map((category) => [category.name, category])),
    [categories],
  );
  const categorySuggestions = sortedCategories.filter((category) => category.parent_id !== null);
  const calculatedTransactionAmount = useMemo(
    () => evaluateAmountExpression(transactionAmountInput),
    [transactionAmountInput],
  );

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    Promise.all([
      fetch("/api/summary").then((r) => r.ok ? r.json() : null),
      fetch("/api/transactions").then((r) => r.ok ? r.json() : null),
      fetch("/api/assets").then((r) => r.ok ? r.json() : null),
      fetch("/api/accounts").then((r) => r.ok ? r.json() : null),
      fetch("/api/categories").then((r) => r.ok ? r.json() : null),
    ]).then(([summaryData, transactionsData, assetsData, accountsData, categoriesData]) => {
      if (summaryData) setSummary(summaryData);
      if (transactionsData) setTransactions(transactionsData);
      if (assetsData) setAssets(assetsData);
      if (accountsData) setAccounts(accountsData);
      if (categoriesData) setCategories(categoriesData);
    }).catch(() => undefined);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/broker/status", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Не удалось проверить сохранённый токен (ошибка ${response.status})`);
        return response.json() as Promise<{ configured: boolean; updated_at: string | null }>;
      })
      .then((status) => {
        if (controller.signal.aborted) return;
        setBrokerConfigured(status.configured);
        setBrokerCredentialUpdatedAt(status.updated_at);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setBrokerStatusError(error instanceof Error ? error.message : "Не удалось проверить токен");
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!["Инвестиции", "Обзор"].includes(activeNav) || !brokerConfigured) {
      setBrokerPortfolio(null);
      setBrokerPortfolioError("");
      return;
    }

    const controller = new AbortController();
    setBrokerPortfolioLoading(true);
    setBrokerPortfolioError("");
    fetch("/api/broker/portfolio", { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as BrokerPortfolio | { detail?: string } | null;
        if (!response.ok) {
          throw new Error(body && "detail" in body && body.detail
            ? body.detail
            : `Не удалось загрузить портфель (ошибка ${response.status})`);
        }
        return body as BrokerPortfolio;
      })
      .then((portfolio) => {
        if (!controller.signal.aborted) setBrokerPortfolio(portfolio);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setBrokerPortfolioError(error instanceof Error ? error.message : "Не удалось загрузить портфель T-Invest");
      })
      .finally(() => {
        if (!controller.signal.aborted) setBrokerPortfolioLoading(false);
      });
    return () => controller.abort();
  }, [activeNav, brokerConfigured, brokerRefreshKey]);

  useEffect(() => {
    if (!selectedAccount) {
      setStatementImports([]);
      return;
    }

    const controller = new AbortController();
    setStatementImportsLoading(true);
    setStatementImports([]);
    setStatementStatus("");
    fetch(`/api/accounts/${selectedAccount.id}/imports`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error(`Не удалось загрузить список импортов (ошибка ${response.status})`);
        const imports = await response.json();
        if (!controller.signal.aborted) setStatementImports(imports);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setStatementStatus(error instanceof Error ? error.message : "Не удалось загрузить список импортов");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setStatementImportsLoading(false);
      });

    return () => controller.abort();
  }, [selectedAccount?.id]);

  async function refreshSummary() {
    const response = await fetch("/api/summary");
    if (response.ok) setSummary(await response.json());
  }

  async function reorderAccounts(draggedId: number, targetId: number) {
    if (draggedId === targetId) return;
    const activeIds = activeAccounts.map((account) => account.id);
    const fromIndex = activeIds.indexOf(draggedId);
    const toIndex = activeIds.indexOf(targetId);
    if (fromIndex < 0 || toIndex < 0) return;
    activeIds.splice(fromIndex, 1);
    activeIds.splice(toIndex, 0, draggedId);

    const orderedIds: number[] = [];
    let activeIndex = 0;
    for (const account of accounts) {
      if (account.archived) {
        orderedIds.push(account.id);
      } else {
        const accountId = activeIds[activeIndex];
        if (accountId === undefined) {
          setAccountOrderError("Не удалось определить новый порядок счетов");
          return;
        }
        orderedIds.push(accountId);
        activeIndex += 1;
      }
    }

    setAccountOrderError("");
    try {
      const response = await fetch("/api/accounts/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account_ids: orderedIds }),
      });
      const body = await response.json().catch(() => null) as Account[] | { detail?: string } | null;
      if (!response.ok) {
        throw new Error(body && !Array.isArray(body) && body.detail
          ? body.detail
          : `Не удалось изменить порядок счетов (ошибка ${response.status})`);
      }
      setAccounts(body as Account[]);
    } catch (error) {
      setAccountOrderError(error instanceof Error ? error.message : "Не удалось изменить порядок счетов");
    }
  }

  async function saveBrokerToken(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBrokerStatusError("");
    setBrokerTokenSaving(true);
    const token = brokerTokenInput;
    setBrokerTokenInput("");
    try {
      const response = await fetch("/api/broker/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await response.json().catch(() => null) as { configured?: boolean; updated_at?: string; detail?: string } | null;
      if (!response.ok) {
        throw new Error(body?.detail || `Не удалось сохранить токен (ошибка ${response.status})`);
      }
      setBrokerConfigured(Boolean(body?.configured));
      setBrokerCredentialUpdatedAt(body?.updated_at || null);
      setBrokerTokenInput("");
      setBrokerStatusError("Токен зашифрован и сохранён. Он не отображается повторно.");
    } catch (error) {
      setBrokerStatusError(error instanceof Error ? error.message : "Не удалось связаться с сервером");
    } finally {
      setBrokerTokenSaving(false);
    }
  }

  async function deleteBrokerToken() {
    if (!window.confirm("Удалить сохранённый токен T-Invest?")) return;
    setBrokerStatusError("");
    setBrokerTokenRemoving(true);
    try {
      const response = await fetch("/api/broker/token", { method: "DELETE" });
      const body = await response.json().catch(() => null) as { configured?: boolean; detail?: string } | null;
      if (!response.ok) throw new Error(body?.detail || `Не удалось удалить токен (ошибка ${response.status})`);
      setBrokerConfigured(false);
      setBrokerCredentialUpdatedAt(null);
      setBrokerPortfolio(null);
      setBrokerStatusError("Сохранённый токен удалён.");
    } catch (error) {
      setBrokerStatusError(error instanceof Error ? error.message : "Не удалось связаться с сервером");
    } finally {
      setBrokerTokenRemoving(false);
    }
  }

  async function exportBackup() {
    setBackupError("");
    setBackupMessage("");
    setBackupBusy(true);
    try {
      const response = await fetch("/api/backup/export");
      if (!response.ok) throw new Error(`Не удалось создать резервную копию (ошибка ${response.status})`);
      const downloadUrl = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = "sablin-finance-backup.json";
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(downloadUrl);
      setBackupMessage("Резервная копия скачана. Токен T-Invest в неё не включён.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Не удалось создать резервную копию");
    } finally {
      setBackupBusy(false);
    }
  }

  async function importBackup(file: File) {
    if (!window.confirm("Импорт заменит все текущие счета, операции, категории, импорты выписок и данные портфеля. Продолжить?")) return;
    setBackupError("");
    setBackupMessage("");
    setBackupBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", file);
      formData.append("confirm_replace", "true");
      const response = await fetch("/api/backup/import", { method: "POST", body: formData });
      const result = await response.json().catch(() => null) as {
        imported?: Record<string, number>;
        broker_token_included?: boolean;
        detail?: string;
      } | null;
      if (!response.ok) {
        throw new Error(result?.detail || `Не удалось импортировать резервную копию (ошибка ${response.status})`);
      }

      const dataResponses = await Promise.all([
        fetch("/api/summary"),
        fetch("/api/transactions"),
        fetch("/api/assets"),
        fetch("/api/accounts"),
        fetch("/api/categories"),
      ]);
      if (dataResponses.some((item) => !item.ok)) {
        throw new Error("Данные импортированы, но интерфейс не смог обновить их. Перезагрузите страницу.");
      }
      const [summaryData, transactionsData, assetsData, accountsData, categoriesData] = await Promise.all(
        dataResponses.map((item) => item.json()),
      );
      setSummary(summaryData);
      setTransactions(transactionsData);
      setAssets(assetsData);
      setAccounts(accountsData);
      setCategories(categoriesData);
      setSelectedAccount(null);
      setStatementImports([]);
      setBackupMessage("Данные из резервной копии восстановлены. Токен T-Invest не входит в копию и остаётся локальным.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Не удалось импортировать резервную копию");
    } finally {
      setBackupBusy(false);
    }
  }

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAccountSaving(true);
    setAccountSaveError("");
    const form = new FormData(event.currentTarget);
    const payload = {
      name: String(form.get("name")),
      bank: String(form.get("bank")),
      account_type: String(form.get("account_type")),
      balance: Number(form.get("balance")),
      currency: String(form.get("currency")),
      color: String(form.get("color")),
      include_in_total: form.get("include_in_total") === "on",
      is_liquid: form.get("is_liquid") === "on",
      is_primary: form.get("is_primary") === "on",
      notes: String(form.get("notes") || ""),
    };
    try {
      const response = await fetch(editingAccount ? `/api/accounts/${editingAccount.id}` : "/api/accounts", {
        method: editingAccount ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const responseBody = await response.text();
        let serverMessage = responseBody;
        try {
          const error = JSON.parse(responseBody);
          serverMessage = error.detail || responseBody;
        } catch {
          // Keep the plain response text for proxy and server errors.
        }
        setAccountSaveError(serverMessage
          ? `Не удалось сохранить счёт (ошибка ${response.status}): ${serverMessage}`
          : `Не удалось сохранить счёт (ошибка ${response.status})`);
        return;
      }
      const saved = await response.json();
      setAccounts((current) => editingAccount
        ? current.map((account) => account.id === saved.id ? saved : saved.is_primary ? { ...account, is_primary: false } : account)
        : [...current.map((account) => saved.is_primary ? { ...account, is_primary: false } : account), saved]);
      if (selectedAccount?.id === saved.id) setSelectedAccount(saved);
      setEditingAccount(null);
      setAccountModalOpen(false);
      refreshSummary();
    } catch (error) {
      setAccountSaveError(error instanceof Error ? `Ошибка соединения: ${error.message}` : "Не удалось связаться с сервером");
    } finally {
      setAccountSaving(false);
    }
  }

  async function deleteAccount(account: Account) {
    if (!window.confirm(`Удалить счёт «${account.name}»?`)) return;
    const response = await fetch(`/api/accounts/${account.id}`, { method: "DELETE" });
    if (response.ok) {
      setAccounts((current) => current.filter((item) => item.id !== account.id));
      setSelectedAccount(null);
      refreshSummary();
    }
  }

  async function toggleArchive(account: Account) {
    const response = await fetch(`/api/accounts/${account.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ archived: !account.archived }),
    });
    if (response.ok) {
      const saved = await response.json();
      setAccounts((current) => current.map((item) => item.id === saved.id ? saved : item));
      if (selectedAccount?.id === saved.id) setSelectedAccount(saved);
    }
  }

  async function handleTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      from_account_id: Number(form.get("from")),
      to_account_id: Number(form.get("to")),
      amount: Number(form.get("amount")),
      rate: Number(form.get("rate") || 1),
    };
    const response = await fetch("/api/accounts/transfer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      const result = await response.json();
      setAccounts((current) => current.map((account) =>
        account.id === result.from.id ? result.from : account.id === result.to.id ? result.to : account));
      setTransferModalOpen(false);
      refreshSummary();
    }
  }

  async function reconcile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const payload = {
      account_id: Number(form.get("account")),
      real_balance: Number(form.get("real_balance")),
    };
    const response = await fetch("/api/accounts/reconcile", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      const saved = await response.json();
      setAccounts((current) => current.map((account) => account.id === saved.id ? saved : account));
      setReconcileModalOpen(false);
      refreshSummary();
    }
  }

  async function importStatement(file: File, accountId: number) {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      setStatementStatus("Поддерживаются только PDF-выписки Т-Банка");
      return;
    }
    setStatementStatus("Импортирование PDF...");
    const formData = new FormData();
    formData.append("file", file);
    formData.append("account_id", String(accountId));
    try {
      const response = await fetch("/api/bank/import/pdf", { method: "POST", body: formData });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(body?.detail || `Не удалось импортировать выписку (ошибка ${response.status})`);
      }
      const result = await response.json();
      setTransactions((current) => [...(result.transactions || []), ...current]);
      setAccounts((current) => current.map((account) => account.id === result.account.id ? result.account : account));
      setSelectedAccount(result.account);
      setStatementImports((current) => [result.import, ...current]);
      setStatementStatus(`Распознано: ${result.parsed}; добавлено: ${result.created}; пропущено: ${result.skipped}`);
      await refreshSummary();
    } catch (error) {
      setStatementStatus(error instanceof Error ? error.message : "Не удалось связаться с сервером");
    }
  }

  async function deleteStatementImport(statement: StatementImport) {
    if (!window.confirm(`Удалить импорт «${statement.file_name}» и ${statement.created} добавленных операций?`)) return;
    setStatementStatus("");
    try {
      const response = await fetch(`/api/bank/imports/${statement.id}`, { method: "DELETE" });
      if (!response.ok) throw new Error(`Не удалось удалить импорт (ошибка ${response.status})`);
      const result = await response.json();
      setTransactions((current) => current.filter((transaction) => transaction.bank_import_id !== statement.id));
      setStatementImports((current) => current.filter((item) => item.id !== statement.id));
      if (result.account) {
        setAccounts((current) => current.map((account) => account.id === result.account.id ? result.account : account));
        setSelectedAccount(result.account);
      }
      setStatementStatus("Импорт и связанные с ним операции удалены");
      await refreshSummary();
    } catch (error) {
      setStatementStatus(error instanceof Error ? error.message : "Не удалось связаться с сервером");
    }
  }

  function exportAccounts() {
    const header = ["Название", "Банк", "Тип", "Валюта", "Баланс", "Учитывать в общем балансе", "Ликвидный счёт"];
    const rows = accounts.filter((account) => !account.archived).map((account) => [
      account.name,
      account.bank,
      account.account_type,
      account.currency,
      account.balance,
      account.include_in_total ? "Да" : "Нет",
      account.is_liquid ? "Да" : "Нет",
    ]);
    const csv = [header, ...rows].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "sablins-finance-accounts.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  function openTransactionEditor(transaction: Transaction) {
    setEditingTransaction(transaction);
    setTransactionKind(transaction.kind);
    setTransactionAmountInput(String(Math.abs(transaction.amount)));
    setTransactionSaveError("");
    setTransactionModalOpen(true);
  }

  async function saveTransaction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setTransactionSaveError("");
    const form = new FormData(event.currentTarget);
    let amount = evaluateAmountExpression(String(form.get("amount") || ""));
    if (amount === null) {
      setTransactionSaveError("Введите корректную сумму операции");
      return;
    }
    const kindValue = String(form.get("kind"));
    if (kindValue !== "income" && kindValue !== "expense" && kindValue !== "transfer") {
      setTransactionSaveError("Выберите тип операции");
      return;
    }
    const kind = kindValue;
    if (kind === "transfer") {
      if (editingTransaction) {
        setTransactionSaveError("Перевод нельзя редактировать как обычную операцию");
        return;
      }
      const fromAccountId = Number(form.get("from_account_id"));
      const toAccountId = Number(form.get("to_account_id"));
      const debtAccountId = form.get("debt_account_id") ? Number(form.get("debt_account_id")) : null;
      if (!fromAccountId || !toAccountId) {
        setTransactionSaveError("Выберите счета для перевода");
        return;
      }
      if (fromAccountId === toAccountId) {
        setTransactionSaveError("Выберите разные счета для перевода");
        return;
      }
      if (transferDebtType !== "none" && !debtAccountId) {
        setTransactionSaveError("Выберите счёт долга");
        return;
      }
      if (transferDebtType !== "none" && debtAccountId && [fromAccountId, toAccountId].includes(debtAccountId)) {
        setTransactionSaveError("Счёт долга должен отличаться от счетов перевода");
        return;
      }
      await submitTransfer({
        from_account_id: fromAccountId,
        to_account_id: toAccountId,
        amount: Math.abs(amount),
        rate: Number(form.get("rate") || 1),
        date: String(form.get("date")),
        debt_type: transferDebtType,
        debt_account_id: debtAccountId,
      });
      return;
    }
    if (kind === "expense") amount = -Math.abs(amount);
    if (kind === "income") amount = Math.abs(amount);
    const title = String(form.get("title"));
    const category = String(form.get("category") || "");
    const matchingImportedTransactions = editingTransaction?.bank_import_id != null && category
      ? transactions.filter((transaction) =>
        transaction.id !== editingTransaction.id
        && transaction.bank_import_id != null
        && transaction.title === title
        && (!transaction.category || transaction.category === "Без категории"))
      : [];
    const payload: TransactionSavePayload = {
      title,
      category,
      amount,
      kind,
      date: String(form.get("date")),
      account_id: form.get("account_id") ? Number(form.get("account_id")) : null,
      comment: String(form.get("comment") || ""),
      tags: String(form.get("tags") || ""),
      checked: editingTransaction?.checked ?? false,
      apply_category_to_imports: false,
    };
    if (matchingImportedTransactions.length > 0) {
      setPendingCategoryAssignment({ payload, title, category });
      return;
    }
    await submitTransaction(payload);
  }

  async function submitTransfer(payload: TransferPayload) {
    setTransactionSaving(true);
    setTransactionSaveError("");
    try {
      const response = await fetch("/api/accounts/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(error?.detail || `Не удалось выполнить перевод (ошибка ${response.status})`);
      }
      const result = await response.json() as { accounts: Account[]; transactions: Transaction[] };
      setAccounts((current) => current.map((account) => result.accounts.find((updated) => updated.id === account.id) || account));
      setTransactions((current) => [...result.transactions, ...current]);
      setTransactionModalOpen(false);
      setEditingTransaction(null);
      setTransferDebtType("none");
      await refreshSummary();
    } catch (error) {
      setTransactionSaveError(error instanceof Error ? error.message : "Не удалось связаться с сервером");
      setTransactionModalOpen(true);
    } finally {
      setTransactionSaving(false);
    }
  }

  async function submitTransaction(payload: TransactionSavePayload) {
    setTransactionSaving(true);
    setTransactionSaveError("");
    try {
      const response = await fetch(editingTransaction ? `/api/transactions/${editingTransaction.id}` : "/api/transactions", {
        method: editingTransaction ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const responseBody = await response.text();
        let serverMessage = responseBody;
        try {
          const error = JSON.parse(responseBody);
          serverMessage = error.detail || responseBody;
        } catch {
          // Keep the plain response text for proxy and server errors.
        }
        throw new Error(serverMessage
          ? `Не удалось сохранить операцию (ошибка ${response.status}): ${serverMessage}`
          : `Не удалось сохранить операцию (ошибка ${response.status})`);
      }
      const saved = await response.json();
      setTransactions((current) => editingTransaction
        ? current.map((item) => {
          if (item.id === saved.id) return saved;
          if (payload.apply_category_to_imports && item.bank_import_id != null && item.title === payload.title && (!item.category || item.category === "Без категории")) {
            return { ...item, category: payload.category };
          }
          return item;
        })
        : [saved, ...current]);
      setTransactionModalOpen(false);
      setEditingTransaction(null);
      setPendingCategoryAssignment(null);
      refreshSummary();
    } catch (error) {
      setTransactionSaveError(error instanceof Error ? error.message : "Не удалось связаться с сервером");
      setTransactionModalOpen(true);
      setPendingCategoryAssignment(null);
    } finally {
      setTransactionSaving(false);
    }
  }

  async function confirmCategoryAssignment(applyToAll: boolean) {
    if (!pendingCategoryAssignment) return;
    const { payload } = pendingCategoryAssignment;
    setPendingCategoryAssignment(null);
    await submitTransaction({ ...payload, apply_category_to_imports: applyToAll });
  }

  async function deleteTransaction(transaction: Transaction) {
    if (!window.confirm(`Удалить операцию «${transaction.title}»?`)) return;
    const response = await fetch(`/api/transactions/${transaction.id}`, { method: "DELETE" });
    if (response.ok) {
      setTransactions((current) => current.filter((item) => transaction.transfer_group_id
        ? item.transfer_group_id !== transaction.transfer_group_id
        : item.id !== transaction.id));
      setSelectedTransactions((current) => current.filter((id) => id !== transaction.id));
      if (transaction.transfer_group_id) {
        const accountsResponse = await fetch("/api/accounts");
        if (accountsResponse.ok) {
          const updatedAccounts: Account[] = await accountsResponse.json();
          setAccounts(updatedAccounts);
          setSelectedAccount((current) => current
            ? updatedAccounts.find((account) => account.id === current.id) || current
            : null);
        }
      }
      refreshSummary();
    }
  }

  async function bulkTransactionAction(action: "delete" | "category" | "account") {
    if (selectedTransactions.length === 0) return;
    if (action === "delete" && !window.confirm(`Удалить выбранные операции (${selectedTransactions.length})?`)) return;
    const payload: { ids: number[]; category?: string; account_id?: number } = { ids: selectedTransactions };
    if (action === "category") payload.category = window.prompt("Назначить категорию:", "") || undefined;
    if (action === "account") payload.account_id = Number(window.prompt("ID счёта для переноса:", "") || 0) || undefined;
    const response = await fetch(action === "delete" ? "/api/transactions/bulk-delete" : "/api/transactions/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (response.ok) {
      const fresh = await fetch("/api/transactions");
      if (fresh.ok) setTransactions(await fresh.json());
      setSelectedTransactions([]);
      refreshSummary();
    }
  }

  async function saveCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCategorySaveError("");
    const form = new FormData(event.currentTarget);
    const parentId = form.get("parent_id") ? Number(form.get("parent_id")) : null;
    const parent = categories.find((category) => category.id === parentId);
    const payload = {
      name: String(form.get("name")),
      parent_id: parentId,
      color: parent?.color || String(form.get("color") || "#7c3aed"),
    };
    try {
      const response = await fetch("/api/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const responseBody = await response.text();
        let serverMessage = responseBody;
        try {
          const error = JSON.parse(responseBody);
          serverMessage = error.detail || responseBody;
        } catch {
          // Keep the plain response text for proxy and server errors.
        }
        throw new Error(serverMessage
          ? `Не удалось создать категорию (ошибка ${response.status}): ${serverMessage}`
          : `Не удалось создать категорию (ошибка ${response.status})`);
      }
      const saved = await response.json();
      setCategories((current) => [...current, saved]);
      setCategoryModalOpen(false);
    } catch (error) {
      setCategorySaveError(error instanceof Error ? error.message : "Не удалось связаться с сервером");
    }
  }

  async function deleteCategory(category: Category) {
    if (!window.confirm(`Удалить категорию «${category.name}»?`)) return;
    const response = await fetch(`/api/categories/${category.id}`, { method: "DELETE" });
    if (response.ok) {
      setCategories((current) => current
        .filter((item) => item.id !== category.id)
        .map((item) => item.parent_id === category.id ? { ...item, parent_id: category.parent_id } : item));
    }
  }

  function exportTransactions() {
    const header = ["Дата", "Операция", "Тип", "Категория", "Сумма", "Счёт", "Комментарий", "Теги"];
    const rows = transactions.map((transaction) => [
      new Date(transaction.date).toLocaleDateString("ru-RU"),
      transaction.title,
      transaction.kind,
      transaction.category,
      transaction.amount,
      transaction.account_id ? accountNameById.get(transaction.account_id) || "" : "",
      transaction.comment || "",
      transaction.tags || "",
    ]);
    const csv = [header, ...rows].map((row) => row.map((value) => `"${String(value).replace(/"/g, '""')}"`).join(";")).join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "sablins-finance-transactions.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  const activeAccounts = accounts.filter((account) => !account.archived);
  const archivedAccounts = accounts.filter((account) => account.archived);
  const primaryAccount = accounts.find((account) => account.is_primary) || null;
  const accountGroups = useMemo(() => {
    const groups = new Map<string, Account[]>();
    activeAccounts.forEach((account) => {
      const group = accountGroup(account);
      groups.set(group, [...(groups.get(group) || []), account]);
    });
    return [...groups.entries()];
  }, [accounts]);
  const accountNameById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account.name])),
    [accounts],
  );
  const overviewData = useMemo(() => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const monthTransactions = transactions.filter((transaction) => new Date(transaction.date) >= monthStart);
    const income = monthTransactions
      .filter((transaction) => transaction.kind === "income")
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const expense = monthTransactions
      .filter((transaction) => transaction.kind === "expense")
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const cashFlow = income - expense;
    const savingsRate = income > 0 ? (cashFlow / income) * 100 : 0;

    const accountAssets = accounts
      .filter((account) => account.include_in_total && !account.archived)
      .filter((account) => !/(кредит|займ|ипотек)/i.test(account.account_type))
      .reduce((sum, account) => sum + account.balance, 0);
    const liabilities = accounts
      .filter((account) => account.include_in_total && !account.archived)
      .filter((account) => /(кредит|займ|ипотек)/i.test(account.account_type))
      .reduce((sum, account) => sum + Math.abs(account.balance), 0);
    const investmentValue = brokerPortfolio?.total_value_rub
      ?? assets.reduce((sum, asset) => sum + asset.quantity * asset.current_price, 0);
    const netWorth = accountAssets - liabilities + investmentValue;
    const liquidFunds = accounts
      .filter((account) => account.is_liquid && !account.archived)
      .reduce((sum, account) => sum + account.balance, 0) + investmentValue;

    const monthly = Array.from({ length: 12 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (11 - index), 1);
      const monthTransactionsForChart = transactions.filter((transaction) => {
        const transactionDate = new Date(transaction.date);
        return transactionDate.getFullYear() === date.getFullYear()
          && transactionDate.getMonth() === date.getMonth();
      });
      return {
        month: date.toLocaleDateString("ru-RU", { month: "short" }),
        income: monthTransactionsForChart
          .filter((transaction) => transaction.kind === "income")
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0),
        expense: monthTransactionsForChart
          .filter((transaction) => transaction.kind === "expense")
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0),
      };
    });

    const expenseByCategory = new Map<string, number>();
    monthTransactions
      .filter((transaction) => transaction.kind === "expense")
      .forEach((transaction) => {
        const category = transaction.category || "Без категории";
        expenseByCategory.set(category, (expenseByCategory.get(category) || 0) + Math.abs(transaction.amount));
      });
    const expenseCategories = [...expenseByCategory.entries()]
      .map(([name, value], index) => ({
        name,
        value,
        color: categories.find((category) => category.name === name)?.color || categoryColors[index % categoryColors.length],
      }))
      .sort((left, right) => right.value - left.value);

    const netWorthHistory = Array.from({ length: 6 }, (_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
      const monthEnd = new Date(date.getFullYear(), date.getMonth() + 1, 0, 23, 59, 59);
      const laterCashFlow = transactions
        .filter((transaction) => {
          const transactionDate = new Date(transaction.date);
          return transactionDate > monthEnd;
        })
        .reduce((sum, transaction) => {
          if (transaction.kind === "income") return sum + Math.abs(transaction.amount);
          if (transaction.kind === "expense") return sum - Math.abs(transaction.amount);
          return sum;
        }, 0);
      return {
        month: date.toLocaleDateString("ru-RU", { month: "short" }),
        value: netWorth - laterCashFlow,
      };
    });

    const previousMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const previousMonthNetWorth = netWorth - transactions
      .filter((transaction) => {
        const date = new Date(transaction.date);
        return date >= monthStart;
      })
      .reduce((sum, transaction) => {
        if (transaction.kind === "income") return sum + Math.abs(transaction.amount);
        if (transaction.kind === "expense") return sum - Math.abs(transaction.amount);
        return sum;
      }, 0);
    const previousChange = previousMonthNetWorth !== 0
      ? ((netWorth - previousMonthNetWorth) / Math.abs(previousMonthNetWorth)) * 100
      : 0;

    return {
      income,
      expense,
      cashFlow,
      savingsRate,
      netWorth,
      liquidFunds,
      monthly,
      expenseCategories,
      netWorthHistory,
      previousChange,
      previousMonthLabel: previousMonth.toLocaleDateString("ru-RU", { month: "long" }),
    };
  }, [accounts, assets, brokerPortfolio, categories, transactions]);
  const filteredTransactions = useMemo(() => {
    const now = new Date();
    let from: Date | null = null;
    let to: Date | null = null;
    if (periodPreset === "today") {
      from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    } else if (periodPreset === "month") {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      to = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    } else if (periodPreset === "last_month") {
      from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    } else if (periodPreset === "year") {
      from = new Date(now.getFullYear(), 0, 1);
      to = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
    } else if (periodPreset === "custom") {
      from = dateFrom ? new Date(`${dateFrom}T00:00:00`) : null;
      to = dateTo ? new Date(`${dateTo}T23:59:59`) : null;
    }
    const search = transactionSearch.trim().toLowerCase();
    return transactions.filter((transaction) => {
      const date = new Date(transaction.date);
      if (from && date < from) return false;
      if (to && date > to) return false;
      if (kindFilter !== "all" && transaction.kind !== kindFilter) return false;
      if (accountFilter !== "all" && String(transaction.account_id ?? "") !== accountFilter) return false;
      if (categoryFilter !== "all" && (categoryFilter === ""
        ? !isUncategorizedTransaction(transaction)
        : transaction.category !== categoryFilter)) return false;
      if (search) {
        const haystack = `${transaction.title} ${transaction.comment || ""} ${transaction.tags || ""} ${transaction.category} ${transaction.amount}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    }).sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime());
  }, [transactions, periodPreset, dateFrom, dateTo, kindFilter, accountFilter, categoryFilter, transactionSearch]);
  const operationPageSize = 30;
  const operationPageCount = Math.max(1, Math.ceil(filteredTransactions.length / operationPageSize));
  const currentOperationPage = Math.min(operationPage, operationPageCount);
  const paginatedTransactions = filteredTransactions.slice(
    (currentOperationPage - 1) * operationPageSize,
    currentOperationPage * operationPageSize,
  );
  const operationPageWindowStart = Math.max(1, Math.min(currentOperationPage - 2, operationPageCount - 4));
  const operationPageNumbers = Array.from(
    { length: Math.min(5, operationPageCount) },
    (_, index) => operationPageWindowStart + index,
  );
  useEffect(() => {
    setOperationPage(1);
  }, [periodPreset, dateFrom, dateTo, kindFilter, accountFilter, categoryFilter, transactionSearch]);
  const operationKpi = useMemo(() => {
    const income = filteredTransactions.filter((item) => item.kind === "income").reduce((sum, item) => sum + Math.abs(item.amount), 0);
    const expense = filteredTransactions.filter((item) => item.kind === "expense").reduce((sum, item) => sum + Math.abs(item.amount), 0);
    return { income, expense, net: income - expense };
  }, [filteredTransactions]);
  const transactionsByDay = useMemo(() => {
    const groups = new Map<string, Transaction[]>();
    filteredTransactions.forEach((transaction) => {
      const key = dateKey(new Date(transaction.date));
      groups.set(key, [...(groups.get(key) || []), transaction]);
    });
    return [...groups.entries()].sort(([left], [right]) => right.localeCompare(left)).map(([key, dayTransactions]) => {
      const [year, month, day] = key.split("-").map(Number);
      const date = new Date(year, month - 1, day);
      const total = dayTransactions.reduce((sum, transaction) => {
        if (transaction.kind === "income") return sum + Math.abs(transaction.amount);
        if (transaction.kind === "expense") return sum - Math.abs(transaction.amount);
        return sum;
      }, 0);
      return {
        key,
        label: date.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" }),
        transactions: dayTransactions,
        total,
      };
    });
  }, [filteredTransactions]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === "n" && (event.altKey || !event.ctrlKey && !event.metaKey)) {
        event.preventDefault();
        setEditingTransaction(null);
        setTransactionKind("expense");
        setTransactionAmountInput("");
        setTransactionSaveError("");
        setTransactionModalOpen(true);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);
  const selectedAccountTransactions = selectedAccount
    ? transactions
      .filter((transaction) => transaction.account_id === selectedAccount.id)
      .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
    : [];
  const currentDate = new Date();
  const selectedAccountMonthTransactions = selectedAccountTransactions.filter((transaction) => {
    const date = new Date(transaction.date);
    return date.getFullYear() === currentDate.getFullYear() && date.getMonth() === currentDate.getMonth();
  });
  const accountBalanceChart = useMemo(() => {
    if (!selectedAccount) return [];
    const today = new Date();
    const todayKey = dateKey(today);
    const firstDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29);
    const firstDayKey = dateKey(firstDay);
    const changesByDate = new Map<string, number>();
    selectedAccountTransactions.forEach((transaction) => {
      const key = dateKey(new Date(transaction.date));
      if (key < firstDayKey || key > todayKey) return;
      const change = transaction.kind === "income"
        ? Math.abs(transaction.amount)
        : transaction.kind === "expense"
          ? -Math.abs(transaction.amount)
          : transaction.kind === "transfer"
            ? transaction.amount
            : 0;
      changesByDate.set(key, (changesByDate.get(key) || 0) + change);
    });
    let balance = selectedAccount.balance - [...changesByDate.values()].reduce((sum, change) => sum + change, 0);
    return Array.from({ length: 30 }, (_, index) => {
      const date = new Date(firstDay.getFullYear(), firstDay.getMonth(), firstDay.getDate() + index);
      const key = dateKey(date);
      balance += changesByDate.get(key) || 0;
      return {
        date: date.toLocaleDateString("ru-RU", { day: "numeric", month: "short" }),
        balance,
      };
    });
  }, [selectedAccount, selectedAccountTransactions]);

  const titleMap: Record<string, string> = {
    "Обзор": "Финансовый обзор",
    "Счета": "Счета",
    "Инвестиции": "Инвестиции",
    "Операции": "Операции",
    "Аналитика": "Аналитика",
    "Настройки": "Настройки",
    "Помощь": "Помощь",
  };

  return (
    <div className="min-h-screen bg-[#f7f8fa] text-[#202226] transition-colors dark:bg-[#09090b] dark:text-zinc-50">
      <aside className="fixed left-0 top-0 z-30 hidden h-screen w-[248px] border-r border-[#eaecf0] bg-white px-4 py-5 md:flex md:flex-col dark:border-white/[0.07] dark:bg-[#0d0d10]/95">
        <div className="mb-8 flex items-center gap-3 px-2">
          <div className="grid h-10 w-10 place-items-center rounded-[14px] bg-[#10a37f] text-sm font-bold text-white shadow-[0_8px_24px_rgba(16,163,127,.18)]">
            <WalletCards size={20} strokeWidth={2.2} />
          </div>
          <div className="whitespace-nowrap text-[15px] font-bold tracking-tight">Sablin's Finance</div>
        </div>
        <nav className="space-y-1">
          <NavItem icon={<LayoutDashboard size={18} />} label="Обзор" active={activeNav === "Обзор"} onClick={() => setActiveNav("Обзор")} />
          <NavItem icon={<WalletCards size={18} />} label="Счета" active={activeNav === "Счета"} onClick={() => setActiveNav("Счета")} />
          <NavItem icon={<ArrowDownLeft size={18} />} label="Операции" active={activeNav === "Операции"} onClick={() => setActiveNav("Операции")} />
          <NavItem icon={<WalletCards size={18} />} label="Бюджет" active={activeNav === "Бюджет"} onClick={() => setActiveNav("Бюджет")} />
          <NavItem icon={<TrendingUp size={18} />} label="Инвестиции" active={activeNav === "Инвестиции"} onClick={() => setActiveNav("Инвестиции")} />
          <NavItem icon={<BarChart3 size={18} />} label="Аналитика" active={activeNav === "Аналитика"} onClick={() => setActiveNav("Аналитика")} />
        </nav>
        <div className="mt-auto space-y-1">
          <NavItem icon={<Settings size={18} />} label="Настройки" active={activeNav === "Настройки"} onClick={() => setActiveNav("Настройки")} />
          <NavItem icon={<CircleHelp size={18} />} label="Помощь" active={activeNav === "Помощь"} onClick={() => setActiveNav("Помощь")} />
          <div className="mt-4 border-t border-zinc-200 px-2 pt-4 text-xs text-zinc-500 dark:border-white/[0.07]">
            Личный аккаунт
          </div>
        </div>
      </aside>

      <main className="md:ml-[248px]">
        <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-[#eaecf0] bg-white/90 px-4 backdrop-blur-xl md:px-7 dark:border-white/[0.07] dark:bg-[#09090b]/85">
          <div />
          <div className="flex items-center gap-2">
            <button onClick={() => setDark((value) => !value)} className="grid h-9 w-9 place-items-center rounded-lg border border-zinc-200 bg-white text-zinc-500 dark:border-white/[0.08] dark:bg-white/[0.04]" aria-label="Сменить тему">
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] space-y-5 p-4 md:p-7">
          {activeNav === "Счета" && (
            <section className="space-y-5">
              <div>
                <h1 className="text-2xl font-semibold">Счета</h1>
                <p className="mt-1 text-sm text-zinc-500">Ваши карты, накопления и вклады · перетащите карточку, чтобы изменить порядок</p>
              </div>
              {accountOrderError && <p role="alert" className="text-sm text-rose-500">{accountOrderError}</p>}
              {activeAccounts.length === 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setEditingAccount(null);
                    setAccountColor("#8b5cf6");
                    setAccountSaveError("");
                    setAccountModalOpen(true);
                  }}
                  className="flex min-h-44 w-full flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-zinc-300 bg-white text-sm font-medium text-zinc-600 transition hover:border-violet-400 hover:text-violet-600 dark:border-white/[0.12] dark:bg-[#111114] dark:text-zinc-300"
                >
                  <span className="grid h-11 w-11 place-items-center rounded-full bg-violet-500/10 text-violet-600"><Plus size={21} /></span>
                  Добавить счёт
                </button>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                    {activeAccounts.map((account) => (
                      <button
                        key={account.id}
                        type="button"
                        draggable
                        aria-label={`Перетащите счёт ${account.name}, чтобы изменить его расположение`}
                        onClick={() => setSelectedAccount(account)}
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", String(account.id));
                          setDraggedAccountId(account.id);
                        }}
                        onDragOver={(event) => {
                          event.preventDefault();
                          setDragOverAccountId(account.id);
                        }}
                        onDragLeave={() => setDragOverAccountId(null)}
                        onDrop={(event) => {
                          event.preventDefault();
                          const droppedId = Number(event.dataTransfer.getData("text/plain")) || draggedAccountId;
                          if (droppedId !== null) void reorderAccounts(droppedId, account.id);
                          setDraggedAccountId(null);
                          setDragOverAccountId(null);
                        }}
                        onDragEnd={() => {
                          setDraggedAccountId(null);
                          setDragOverAccountId(null);
                        }}
                        className={`flex min-h-44 flex-col rounded-2xl border border-zinc-200 bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:border-white/[0.08] dark:bg-[#111114] ${draggedAccountId === account.id ? "opacity-50" : ""} ${dragOverAccountId === account.id ? "ring-2 ring-violet-500" : ""}`}
                        style={{ borderTopColor: account.color, borderTopWidth: 3 }}
                      >
                        <div className="flex w-full items-start justify-between gap-2">
                          <span className="grid h-10 w-10 place-items-center rounded-xl" style={{ color: account.color, backgroundColor: `${account.color}18` }}><WalletCards size={19} /></span>
                          <span className="flex items-center gap-1">
                            <GripVertical size={15} className="text-zinc-400" aria-hidden="true" />
                            {account.is_primary && <span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] text-amber-600 dark:text-amber-400">Основной</span>}
                            <span className="rounded-full bg-zinc-100 px-2 py-1 text-[10px] text-zinc-500 dark:bg-white/[0.06]">{account.currency}</span>
                          </span>
                        </div>
                        <span className="mt-4 w-full truncate text-sm font-semibold">{account.name}</span>
                        <span className="mt-1 w-full truncate text-xs text-zinc-500">{account.bank || "Банк не указан"} · {account.account_type}</span>
                        <span className={`mt-auto pt-4 text-lg font-semibold ${account.balance < 0 ? "text-rose-500" : ""}`}>{formatMoney(account.balance, account.currency)}</span>
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingAccount(null);
                        setAccountColor("#8b5cf6");
                        setAccountSaveError("");
                        setAccountModalOpen(true);
                      }}
                      className="flex min-h-44 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-zinc-300 bg-white text-sm font-medium text-zinc-500 transition hover:border-violet-400 hover:text-violet-600 dark:border-white/[0.12] dark:bg-[#111114]"
                    >
                      <span className="grid h-10 w-10 place-items-center rounded-full bg-violet-500/10 text-violet-600"><Plus size={19} /></span>
                      Добавить счёт
                    </button>
                  </div>
                </>
              )}
              {archivedAccounts.length > 0 && (
                <details className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#111114]">
                  <summary className="cursor-pointer text-sm font-semibold">Архивные счета ({archivedAccounts.length})</summary>
                  <div className="mt-3 divide-y divide-zinc-100 dark:divide-white/[0.06]">
                    {archivedAccounts.map((account) => (
                      <button key={account.id} onClick={() => setSelectedAccount(account)} className="flex w-full items-center justify-between py-3 text-sm text-left">
                        <span>{account.name}</span><span className={account.balance < 0 ? "text-rose-500" : ""}>{formatMoney(account.balance, account.currency)}</span>
                      </button>
                    ))}
                  </div>
                </details>
              )}
            </section>
          )}

          {activeNav === "Операции" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold">Операции</h1>
                  <p className="mt-1 text-sm text-zinc-500">Все операции, включая импортированные из выписок</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setCategoryColor("#7c3aed");
                      setCategoryParentId("");
                      setCategorySaveError("");
                      setCategoryModalOpen(true);
                    }}
                    className="flex h-10 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-white/[0.08] dark:bg-white/[0.04]"
                  >
                    <Plus size={15} />Категории
                  </button>
                  <button
                    onClick={() => {
                      setEditingTransaction(null);
                      setTransactionKind("expense");
                      setTransferDebtType("none");
                      setTransactionAmountInput("");
                      setTransactionSaveError("");
                      setTransactionModalOpen(true);
                    }}
                    className="flex h-10 items-center gap-2 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white hover:bg-violet-500"
                  >
                    <Plus size={16} />Добавить операцию
                  </button>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <Card><p className="text-xs text-zinc-500">Доходы</p><p className="mt-2 text-xl font-semibold text-emerald-500">{formatMoney(operationKpi.income)}</p></Card>
                <Card><p className="text-xs text-zinc-500">Расходы</p><p className="mt-2 text-xl font-semibold text-rose-500">{formatMoney(operationKpi.expense)}</p></Card>
                <Card><p className="text-xs text-zinc-500">Сальдо</p><p className={`mt-2 text-xl font-semibold ${operationKpi.net >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{operationKpi.net > 0 ? "+" : ""}{formatMoney(operationKpi.net)}</p></Card>
              </div>

              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    ["all", "Все время"],
                    ["today", "Сегодня"],
                    ["month", "Текущий месяц"],
                    ["last_month", "Прошлый месяц"],
                    ["year", "Год"],
                    ["custom", "Период"],
                  ].map(([preset, label]) => (
                    <button key={preset} onClick={() => setPeriodPreset(preset)} className={`h-9 rounded-lg px-3 text-xs ${periodPreset === preset ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>
                      {preset === "custom" && <CalendarDays className="mr-1 inline" size={13} />}{label}
                    </button>
                  ))}
                  {periodPreset === "custom" && (
                    <>
                      <input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-transparent px-2 text-xs dark:border-white/[0.08]" />
                      <span className="text-xs text-zinc-500">—</span>
                      <input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-transparent px-2 text-xs dark:border-white/[0.08]" />
                    </>
                  )}
                </div>
                <div className="mt-4 grid gap-2 lg:grid-cols-[minmax(180px,1fr)_repeat(3,minmax(130px,auto))]">
                  <label className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 dark:border-white/[0.08]">
                    <Search size={14} className="text-zinc-400" />
                    <input value={transactionSearch} onChange={(event) => setTransactionSearch(event.target.value)} placeholder="Поиск операций" autoComplete="off" className="min-w-0 flex-1 bg-transparent text-xs outline-none" />
                  </label>
                  <select value={kindFilter} onChange={(event) => setKindFilter(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все типы</option><option value="income">Доход</option><option value="expense">Расход</option><option value="transfer">Перевод</option></select>
                  <select value={accountFilter} onChange={(event) => setAccountFilter(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все счета</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>
                  <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все категории</option><option value="">Без категории</option>{sortedCategories.map((category) => <option key={category.id} value={category.name}>{category.parent_id ? "— " : ""}{category.name}</option>)}</select>
                </div>
              </Card>

              {transactionsByDay.length === 0 ? (
                <Card><p className="py-8 text-center text-sm text-zinc-500">Операций за выбранный период нет</p></Card>
              ) : (
                <div className="space-y-4">
                  {transactionsByDay.map((group) => (
                    <Card key={group.key}>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-white/[0.04]">
                        <span className="font-semibold">{group.label}</span>
                        <span className="text-xs text-zinc-500">Итог дня: <strong className={group.total >= 0 ? "text-emerald-500" : "text-rose-500"}>{group.total > 0 ? "+" : ""}{formatMoney(group.total)}</strong></span>
                      </div>
                      <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                        {group.transactions.map((transaction) => {
                          const transactionCategory = categoryByName.get(transaction.category);
                          const uncategorized = isUncategorizedTransaction(transaction);
                          return (
                            <div key={transaction.id} className={`flex items-center gap-3 py-3 ${uncategorized ? "rounded-lg bg-zinc-500/[0.05] px-2" : ""}`}>
                            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${uncategorized ? "bg-zinc-500/10 text-zinc-400" : transaction.kind === "income" ? "bg-emerald-500/10 text-emerald-500" : transaction.kind === "transfer" ? "bg-zinc-500/10 text-zinc-500" : "bg-rose-500/10 text-rose-500"}`}>
                              {transaction.kind === "income" ? <ArrowDownLeft size={17} /> : transaction.kind === "transfer" ? <ArrowLeftRight size={17} /> : <ArrowUpRight size={17} />}
                            </span>
                            <button disabled={transaction.kind === "transfer"} onClick={() => openTransactionEditor(transaction)} className={`min-w-0 flex-1 text-left ${transaction.kind === "transfer" ? "cursor-default" : ""}`}>
                              <span className={`block truncate text-sm font-medium ${uncategorized ? "text-zinc-500 dark:text-zinc-400" : ""}`}>{transaction.title}</span>
                              <span className="mt-1 flex min-w-0 items-center gap-1.5 truncate text-xs text-zinc-500">
                                {!uncategorized ? (
                                  <span className="inline-flex max-w-[45%] shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5" style={{ backgroundColor: `${transactionCategory?.color || "#71717a"}18` }}>
                                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: transactionCategory?.color || "#71717a" }} />
                                    <span className="truncate">{transaction.category}</span>
                                  </span>
                                ) : <span className="shrink-0 text-zinc-400">Без категории</span>}
                                <span className="truncate">· {transaction.account_id == null ? "Счёт не указан" : accountNameById.get(transaction.account_id) || "Счёт удалён"} · {new Date(transaction.date).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</span>
                              </span>
                            </button>
                            <span className={`shrink-0 text-sm font-semibold ${uncategorized ? "text-zinc-400" : transaction.kind === "income" ? "text-emerald-500" : transaction.kind === "expense" ? "text-rose-500" : "text-zinc-500"}`}>
                              {transaction.kind === "income" ? "+" : transaction.kind === "expense" || transaction.kind === "transfer" && transaction.amount < 0 ? "−" : transaction.kind === "transfer" ? "+" : ""}{formatMoney(Math.abs(transaction.amount))}
                            </span>
                            <button onClick={() => deleteTransaction(transaction)} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-rose-500/10 hover:text-rose-500" aria-label="Удалить операцию"><Trash2 size={15} /></button>
                          </div>
                          );
                        })}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeNav === "Бюджет" && <section />}

          {activeNav === "Инвестиции" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold">Инвестиции</h1>
                  <p className="mt-1 text-sm text-zinc-500">Портфели и позиции из T-Invest</p>
                </div>
                {brokerConfigured && <button onClick={() => setBrokerRefreshKey((key) => key + 1)} disabled={brokerPortfolioLoading} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm disabled:opacity-50 dark:border-white/[0.08]">{brokerPortfolioLoading ? "Обновление..." : "Обновить данные"}</button>}
              </div>
              {!brokerConfigured ? (
                <Card>
                  <div className="py-8 text-center">
                    <p className="text-sm font-medium">Подключите T-Invest</p>
                    <p className="mt-2 text-sm text-zinc-500">Сохраните токен только для чтения в настройках, чтобы загрузить счета и позиции.</p>
                    <button onClick={() => setActiveNav("Настройки")} className="mt-4 h-9 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white">Открыть настройки</button>
                  </div>
                </Card>
              ) : brokerPortfolioLoading && !brokerPortfolio ? (
                <Card><p className="py-10 text-center text-sm text-zinc-500">Загружаем портфель T-Invest…</p></Card>
              ) : brokerPortfolioError ? (
                <Card>
                  <p role="alert" className="text-sm text-rose-500">{brokerPortfolioError}</p>
                  <button onClick={() => setBrokerRefreshKey((key) => key + 1)} className="mt-3 h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.08]">Повторить загрузку</button>
                </Card>
              ) : brokerPortfolio ? (
                <>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Card><p className="text-xs text-zinc-500">Стоимость портфелей</p><p className="mt-2 text-xl font-semibold">{formatMoney(brokerPortfolio.total_value_rub)}</p></Card>
                    <Card><p className="text-xs text-zinc-500">Расчётная стоимость покупки</p><p className="mt-2 text-xl font-semibold">{formatMoney(brokerPortfolio.total_cost_rub)}</p></Card>
                    <Card><p className="text-xs text-zinc-500">Ожидаемая доходность</p><p className={`mt-2 text-xl font-semibold ${brokerPortfolio.total_yield_rub >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{brokerPortfolio.total_yield_rub > 0 ? "+" : ""}{formatMoney(brokerPortfolio.total_yield_rub)}</p></Card>
                    <Card><p className="text-xs text-zinc-500">Счета · позиции</p><p className="mt-2 text-xl font-semibold">{brokerPortfolio.accounts.length} · {brokerPortfolio.positions.length}</p></Card>
                  </div>
                  {brokerPortfolio.accounts.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {brokerPortfolio.accounts.map((account) => (
                        <Card key={account.id}>
                          <p className="truncate text-sm font-medium">{account.name}</p>
                          <p className="mt-2 text-lg font-semibold">{formatMoney(account.value_rub)}</p>
                          <p className={`mt-1 text-xs ${account.yield_rub >= 0 ? "text-emerald-500" : "text-rose-500"}`}>Доходность: {account.yield_rub > 0 ? "+" : ""}{formatMoney(account.yield_rub)}</p>
                        </Card>
                      ))}
                    </div>
                  )}
                  <Card>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-sm font-semibold">Позиции</h2>
                      <p className="text-xs text-zinc-500">Обновлено: {new Date(brokerPortfolio.fetched_at).toLocaleString("ru-RU")}</p>
                    </div>
                    {brokerPortfolio.positions.length === 0 ? (
                      <p className="py-8 text-center text-sm text-zinc-500">Открытых позиций нет</p>
                    ) : (
                      <div className="mt-3 overflow-x-auto">
                        <table className="w-full min-w-[760px] text-left text-sm">
                          <thead className="text-xs text-zinc-500">
                            <tr><th className="py-2 pr-3 font-medium">Инструмент</th><th className="py-2 pr-3 font-medium">Счёт</th><th className="py-2 pr-3 text-right font-medium">Количество</th><th className="py-2 pr-3 text-right font-medium">Цена</th><th className="py-2 pr-3 text-right font-medium">Стоимость</th><th className="py-2 text-right font-medium">Доходность, ₽</th></tr>
                          </thead>
                          <tbody className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                            {brokerPortfolio.positions.map((position, index) => (
                              <tr key={`${position.account_id}-${position.instrument_id}-${index}`}>
                                <td className="py-3 pr-3"><span className="block max-w-48 truncate font-medium" title={position.instrument_id}>{position.instrument_id}</span><span className="text-xs text-zinc-500">{position.instrument_type}</span></td>
                                <td className="max-w-40 truncate py-3 pr-3 text-zinc-500">{position.account_name}</td>
                                <td className="py-3 pr-3 text-right">{new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 4 }).format(position.quantity)}</td>
                                <td className="py-3 pr-3 text-right">{formatMoney(position.current_price, position.currency)}</td>
                                <td className="py-3 pr-3 text-right">{formatMoney(position.market_value, position.currency)}</td>
                                <td className={`py-3 text-right ${position.yield_rub >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{position.yield_rub > 0 ? "+" : ""}{formatMoney(position.yield_rub)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </Card>
                </>
              ) : (
                <Card><p className="py-10 text-center text-sm text-zinc-500">Портфель ещё не загружен</p></Card>
              )}
            </section>
          )}

          {activeNav === "Настройки" && (
            <section className="max-w-3xl space-y-5">
              <div>
                <h1 className="text-2xl font-semibold">Настройки</h1>
                <p className="mt-1 text-sm text-zinc-500">Подключения и защита данных</p>
              </div>
              <Card>
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-500/10 text-emerald-500"><Download size={19} /></div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold">Резервная копия данных</h2>
                    <p className="mt-1 text-xs leading-5 text-zinc-500">Экспорт и восстановление счетов, операций, категорий, импортов выписок и портфеля в JSON-файле. Импорт заменяет соответствующие текущие данные. Токен T-Invest не включается в копию; уже сохранённый на этом компьютере токен при импорте сохраняется.</p>
                  </div>
                </div>
                <input
                  ref={backupFileInputRef}
                  type="file"
                  accept=".json,application/json"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0];
                    event.currentTarget.value = "";
                    if (file) void importBackup(file);
                  }}
                />
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" onClick={() => void exportBackup()} disabled={backupBusy} className="flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white disabled:opacity-50">
                    <Download size={15} />{backupBusy ? "Подождите..." : "Экспортировать"}
                  </button>
                  <button type="button" onClick={() => backupFileInputRef.current?.click()} disabled={backupBusy} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm disabled:opacity-50 dark:border-white/[0.08]">
                    <Upload size={15} />Импортировать
                  </button>
                </div>
                {backupMessage && <p role="status" className="mt-3 text-sm text-emerald-500">{backupMessage}</p>}
                {backupError && <p role="alert" className="mt-3 text-sm text-rose-500">{backupError}</p>}
              </Card>
              <Card>
                <div className="flex items-start gap-3">
                  <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-violet-500/10 text-violet-500"><WalletCards size={19} /></div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold">T-Invest API</h2>
                    <p className="mt-1 text-xs leading-5 text-zinc-500">Используйте токен только для чтения. Токен шифруется Windows DPAPI от имени текущего пользователя, хранится зашифрованным в локальной базе и никогда не возвращается интерфейсу. Он используется только backend для запросов чтения портфеля по HTTPS.</p>
                    {brokerConfigured && <p className="mt-2 text-xs text-emerald-500">Токен сохранён{brokerCredentialUpdatedAt ? ` · ${new Date(brokerCredentialUpdatedAt).toLocaleString("ru-RU")}` : ""}. Значение скрыто.</p>}
                    {!brokerConfigured && <p className="mt-2 text-xs text-zinc-500">Создайте Read-only token в настройках T-Invest и вставьте его сюда.</p>}
                  </div>
                </div>
                <form onSubmit={saveBrokerToken} autoComplete="off" className="mt-5 space-y-3">
                  <label className="block text-xs text-zinc-500">Токен доступа
                    <input type="password" autoComplete="new-password" value={brokerTokenInput} onChange={(event) => setBrokerTokenInput(event.target.value)} required placeholder={brokerConfigured ? "Введите новый токен для замены" : "Вставьте Read-only token"} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="submit" disabled={brokerTokenSaving || !brokerTokenInput.trim()} className="h-9 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-50">{brokerTokenSaving ? "Шифрование и сохранение..." : brokerConfigured ? "Заменить токен" : "Сохранить токен"}</button>
                    {brokerConfigured && <button type="button" onClick={() => void deleteBrokerToken()} disabled={brokerTokenRemoving} className="h-9 rounded-lg border border-rose-500/30 px-4 text-sm text-rose-500 disabled:opacity-50">{brokerTokenRemoving ? "Удаление..." : "Удалить токен"}</button>}
                  </div>
                </form>
                {brokerStatusError && <p role="status" className="mt-3 text-sm text-zinc-500">{brokerStatusError}</p>}
                <p className="mt-4 border-t border-zinc-100 pt-3 text-xs leading-5 text-zinc-500 dark:border-white/[0.06]">DPAPI не позволит расшифровать базу на другом компьютере или под другой учётной записью Windows. Запросы брокеру выполняются только для получения списка счетов и позиций; торговые операции приложение не отправляет.</p>
              </Card>
            </section>
          )}

          {activeNav === "Аналитика" && (
            <section>
              <h1 className="text-2xl font-semibold">Аналитика</h1>
            </section>
          )}

          {activeNav === "Обзор" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold">Финансовый обзор</h1>
                  <p className="mt-1 text-sm text-zinc-500">Сводка за текущий месяц в рублях</p>
                </div>
                <button onClick={() => setActiveNav("Операции")} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-xs text-zinc-500 dark:border-white/[0.08] dark:bg-white/[0.04]">
                  <CalendarDays size={14} /> Текущий месяц
                </button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <MetricCard label="Чистый капитал" value={formatMoney(overviewData.netWorth)} detail={`${overviewData.previousChange >= 0 ? "+" : ""}${overviewData.previousChange.toFixed(1)}% к прошлому месяцу`} icon={<WalletCards size={18} />} featured featuredTone={overviewData.netWorth >= 0 ? "positive" : "negative"} />
                <MetricCard label="Ликвидные средства" value={formatMoney(overviewData.liquidFunds)} detail="Отмеченные счета + инвестиции" icon={<WalletCards size={18} />} positive />
                <MetricCard label="Денежный поток" value={`${overviewData.cashFlow >= 0 ? "+" : ""}${formatMoney(overviewData.cashFlow)}`} icon={<ArrowLeftRight size={18} />} positive={overviewData.cashFlow >= 0} tone={overviewData.cashFlow >= 0 ? "positive" : "negative"} />
                <MetricCard label="Норма сбережений" value={`${overviewData.savingsRate.toFixed(1)}%`} icon={<TrendingUp size={18} />} positive={overviewData.savingsRate >= 0} tone={overviewData.savingsRate >= 0 ? "positive" : "negative"} />
                <MetricCard
                  label="Инвестиционный портфель"
                  value={formatMoney(brokerPortfolio?.total_value_rub ?? assets.reduce((sum, asset) => sum + asset.quantity * asset.current_price, 0))}
                  detail={brokerPortfolio
                    ? `P&L: ${brokerPortfolio.total_yield_rub >= 0 ? "+" : ""}${formatMoney(brokerPortfolio.total_yield_rub)}`
                    : `P&L: ${summary.portfolio_profit >= 0 ? "+" : ""}${formatMoney(summary.portfolio_profit)}`}
                  detailTone={(brokerPortfolio?.total_yield_rub ?? summary.portfolio_profit) >= 0 ? "positive" : "negative"}
                  icon={<BarChart3 size={18} />}
                  positive
                />
              </div>

              <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,.75fr)]">
                <Card>
                  <div className="flex items-start justify-between">
                    <CardHeader title="Доходы и расходы" subtitle="По месяцам за последние 12 месяцев" />
                    <button onClick={() => setActiveNav("Аналитика")} className="text-xs font-medium text-[#10a37f]">Аналитика</button>
                  </div>
                  <div className="mt-5 h-[260px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overviewData.monthly} barGap={4}>
                        <CartesianGrid vertical={false} stroke="rgba(127,127,127,.12)" />
                        <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 12 }} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 11 }} tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
                        <Tooltip formatter={(value: number) => formatMoney(Number(value))} cursor={{ fill: "rgba(127,127,127,.05)" }} />
                        <Bar dataKey="income" name="Доходы" fill="#10a37f" radius={[5, 5, 0, 0]} maxBarSize={28} />
                        <Bar dataKey="expense" name="Расходы" fill="#f43f5e" radius={[5, 5, 0, 0]} maxBarSize={28} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card>
                  <div className="flex items-start justify-between">
                    <CardHeader title="Расходы по категориям" subtitle="Структура за текущий месяц" />
                    <button onClick={() => setActiveNav("Бюджет")} className="text-xs font-medium text-[#10a37f]">Бюджет</button>
                  </div>
                  <div className="mt-3 h-[220px]">
                    {overviewData.expenseCategories.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={overviewData.expenseCategories} dataKey="value" nameKey="name" innerRadius={62} outerRadius={86} paddingAngle={2}>
                            {overviewData.expenseCategories.map((entry) => <Cell key={entry.name} fill={entry.color} />)}
                          </Pie>
                          <Tooltip formatter={(value: number) => formatMoney(Number(value))} />
                        </PieChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="grid h-full place-items-center text-sm text-zinc-400">Нет расходов за период</div>
                    )}
                  </div>
                  <div className="space-y-2">
                    {overviewData.expenseCategories.slice(0, 5).map((entry) => (
                      <div key={entry.name} className="flex items-center gap-2 text-xs">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
                        <span className="min-w-0 flex-1 truncate text-zinc-500">{entry.name}</span>
                        <span className="font-medium">{formatMoney(entry.value)}</span>
                      </div>
                    ))}
                  </div>
                </Card>
              </div>

              <Card>
                <div className="flex items-start justify-between">
                  <CardHeader title="Динамика чистого капитала"                   subtitle="Рост активов за последние 6 месяцев" />
                  <div className="text-right">
                    <p className={`text-sm font-semibold ${overviewData.previousChange >= 0 ? "text-emerald-500" : "text-rose-500"}`}>
                      {overviewData.previousChange >= 0 ? "+" : ""}{overviewData.previousChange.toFixed(1)}%
                    </p>
                    <p className="mt-0.5 text-[11px] text-zinc-400">к {overviewData.previousMonthLabel}</p>
                  </div>
                </div>
                <div className="mt-5 h-[280px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={overviewData.netWorthHistory}>
                      <defs>
                        <linearGradient id="netWorthGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor={overviewData.netWorth < 0 ? "#f43f5e" : "#10a37f"} stopOpacity={0.28} />
                          <stop offset="95%" stopColor={overviewData.netWorth < 0 ? "#f43f5e" : "#10a37f"} stopOpacity={0} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="rgba(127,127,127,.12)" />
                      <XAxis dataKey="month" axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 12 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 11 }} tickFormatter={(value) => `${Math.round(Number(value) / 1000)}k`} />
                      <Tooltip formatter={(value: number) => formatMoney(Number(value))} />
                      <Area type="monotone" dataKey="value" name="Чистый капитал" stroke={overviewData.netWorth < 0 ? "#f43f5e" : "#10a37f"} strokeWidth={2.5} fill="url(#netWorthGradient)" />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </section>
          )}

          {false && (
            accounts.length === 0 && transactions.length === 0 && assets.length === 0 ? (
              <Card>
                <div className="py-12 text-center">
                  <p className="text-sm font-medium">Обзор пуст</p>
                  <p className="mt-1 text-xs text-zinc-500">Добавьте счёт или операцию, чтобы начать.</p>
                </div>
              </Card>
            ) : (
            <>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <MetricCard label="Общий баланс" value={formatMoney(summary.balance)} icon={<WalletCards size={18} />} featured />
                <MetricCard label="Доходы" value={formatMoney(summary.income)} icon={<ArrowDownLeft size={18} />} positive />
                <MetricCard label="Расходы" value={formatMoney(summary.expense)} icon={<ArrowUpRight size={18} />} />
                <MetricCard label="Накопления" value={formatMoney(summary.savings)} icon={<TrendingUp size={18} />} positive />
              </div>

              <div className="grid gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(300px,.75fr)]">
                <Card>
                  <div className="flex items-start justify-between">
                    <CardHeader title="Движение средств" subtitle="Доходы и расходы за последние 6 месяцев" />
                    <button className="flex h-9 items-center gap-2 rounded-lg border border-[#eaecf0] px-3 text-xs text-zinc-500 dark:border-white/[0.08]">Последние 6 месяцев <ChevronDown size={13} /></button>
                  </div>
                  <div className="mt-7 flex h-52 items-end gap-3 sm:gap-5">
                    {[1, 2, 3, 4, 5, 6].map((month) => {
                      const date = new Date();
                      date.setMonth(date.getMonth() - (6 - month));
                      const monthTransactions = transactions.filter((item) => {
                        const itemDate = new Date(item.date);
                        return itemDate.getFullYear() === date.getFullYear() && itemDate.getMonth() === date.getMonth();
                      });
                      const income = monthTransactions.filter((item) => item.kind === "income").reduce((sum, item) => sum + Math.abs(item.amount), 0);
                      const expense = monthTransactions.filter((item) => item.kind === "expense").reduce((sum, item) => sum + Math.abs(item.amount), 0);
                      const max = Math.max(income, expense, 1);
                      return (
                        <div key={month} className="flex h-full flex-1 flex-col items-center justify-end">
                          <div className="flex h-[180px] w-full items-end justify-center gap-1">
                            <div className="w-[24%] rounded-t-md bg-[#10a37f]" style={{ height: `${Math.max(8, (income / max) * 100)}%` }} title={`Доход: ${formatMoney(income)}`} />
                            <div className="w-[24%] rounded-t-md bg-[#ed7a78]" style={{ height: `${Math.max(8, (expense / max) * 100)}%` }} title={`Расход: ${formatMoney(expense)}`} />
                          </div>
                          <span className="mt-2 text-[11px] text-zinc-400">{date.toLocaleDateString("ru-RU", { month: "short" })}</span>
                        </div>
                      );
                    })}
                  </div>
                </Card>

                <Card>
                  <div className="flex items-start justify-between">
                    <CardHeader title="Мои счета" subtitle={`${activeAccounts.length} активных счета`} />
                    <button onClick={() => setActiveNav("Счета")} className="text-xs font-medium text-[#10a37f]">Все счета</button>
                  </div>
                  <div className="mt-5 space-y-1">
                    {activeAccounts.slice(0, 5).map((account) => (
                      <button key={account.id} onClick={() => setSelectedAccount(account)} className="flex w-full items-center gap-3 rounded-xl px-1 py-2.5 text-left transition hover:bg-zinc-50 dark:hover:bg-white/[0.04]">
                        <div className="grid h-10 w-10 place-items-center rounded-xl" style={{ color: account.color, backgroundColor: `${account.color}16` }}><WalletCards size={17} /></div>
                        <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{account.name}</div><div className="mt-0.5 text-[11px] text-zinc-400">{account.bank}</div></div>
                        <div className="text-sm font-semibold">{formatMoney(account.balance, account.currency)}</div>
                      </button>
                    ))}
                    {activeAccounts.length === 0 && <div className="py-8 text-center text-sm text-zinc-400">Счетов пока нет</div>}
                  </div>
                </Card>
              </div>

              <Card>
                <div className="flex items-start justify-between">
                  <CardHeader title="Последние операции" subtitle="Недавняя активность по всем счетам" />
                  <button onClick={() => setActiveNav("Операции")} className="text-xs font-medium text-[#10a37f]">Все операции</button>
                </div>
                <div className="mt-4 divide-y divide-[#f0f1f3] dark:divide-white/[0.06]">
                  {transactions.slice(0, 6).map((transaction) => (
                    <button key={transaction.id} disabled={transaction.kind === "transfer"} onClick={() => openTransactionEditor(transaction)} className={`flex w-full items-center gap-3 py-3 text-left ${transaction.kind === "transfer" ? "cursor-default" : ""}`}>
                      <div className={`grid h-10 w-10 place-items-center rounded-xl ${isUncategorizedTransaction(transaction) ? "bg-zinc-500/10 text-zinc-400" : transaction.kind === "income" ? "bg-[#10a37f]/10 text-[#10a37f]" : transaction.kind === "transfer" ? "bg-zinc-100 text-zinc-500 dark:bg-white/[0.05]" : "bg-[#ed7a78]/10 text-[#d66a68]"}`}>
                        {transaction.kind === "income" ? <ArrowDownLeft size={18} /> : transaction.kind === "transfer" ? <ArrowLeftRight size={18} /> : <ArrowUpRight size={18} />}
                      </div>
                      <div className="min-w-0 flex-1"><div className={`truncate text-sm font-medium ${isUncategorizedTransaction(transaction) ? "text-zinc-500 dark:text-zinc-400" : ""}`}>{transaction.title}</div><div className="mt-0.5 text-xs text-zinc-400">{transaction.category || "Без категории"} · {new Date(transaction.date).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}</div></div>
                      <div className={`text-sm font-semibold ${isUncategorizedTransaction(transaction) ? "text-zinc-400" : transaction.kind === "income" ? "text-[#10a37f]" : transaction.kind === "transfer" ? "text-zinc-500" : ""}`}>{transaction.kind === "income" ? "+" : transaction.kind === "expense" || transaction.kind === "transfer" && transaction.amount < 0 ? "−" : transaction.kind === "transfer" ? "+" : ""}{formatMoney(Math.abs(transaction.amount))}</div>
                    </button>
                  ))}
                  {transactions.length === 0 && <div className="py-10 text-center text-sm text-zinc-400">Операций пока нет</div>}
                </div>
              </Card>
            </>
            )
          )}

          {false && (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Card><p className="text-xs text-zinc-500">Общий баланс</p><p className="mt-2 text-2xl font-semibold">{formatMoney(activeAccounts.filter((a) => a.include_in_total).reduce((sum, a) => sum + a.balance, 0))}</p></Card>
                <Card><p className="text-xs text-zinc-500">Активные счета</p><p className="mt-2 text-2xl font-semibold">{activeAccounts.length}</p></Card>
                <Card><p className="text-xs text-zinc-500">Архивные счета</p><p className="mt-2 text-2xl font-semibold">{archivedAccounts.length}</p></Card>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setTransferModalOpen(true)} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-white/[0.08] dark:bg-white/[0.04]"><ArrowLeftRight size={15} />Перевод</button>
                <button onClick={() => setReconcileModalOpen(true)} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-white/[0.08] dark:bg-white/[0.04]"><MoreHorizontal size={15} />Сверить баланс</button>
                <button onClick={exportAccounts} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-white/[0.08] dark:bg-white/[0.04]"><Download size={15} />Экспортировать в Таблицы</button>
              </div>

              {accountGroups.map(([groupName, groupAccounts]) => (
                <Card key={groupName}>
                  <div className="mb-3 flex items-center justify-between">
                    <h2 className="text-sm font-semibold">{groupName}</h2>
                    <span className="text-sm font-semibold">{formatMoney(groupAccounts.filter((a) => a.include_in_total).reduce((sum, a) => sum + a.balance, 0))}</span>
                  </div>
                  <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                    {groupAccounts.map((account) => (
                      <button key={account.id} onClick={() => setSelectedAccount(account)} className="flex w-full items-center gap-3 py-3 text-left">
                        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ color: account.color, backgroundColor: `${account.color}18` }}><WalletCards size={18} /></div>
                        <div className="min-w-0 flex-1"><div className="truncate text-sm font-medium">{account.name}</div><div className="text-xs text-zinc-500">{account.bank} · {account.currency}</div></div>
                        <div className="text-right"><div className="text-sm font-semibold">{formatMoney(account.balance, account.currency)}</div><div className="text-[10px] text-zinc-500">{account.include_in_total ? "В общем балансе" : "Не учитывается"}</div></div>
                      </button>
                    ))}
                  </div>
                </Card>
              ))}
              {accountGroups.length === 0 && <Card><div className="py-10 text-center text-sm text-zinc-500">Счетов пока нет. Добавьте первый счёт.</div></Card>}
              {archivedAccounts.length > 0 && (
                <details className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#111114]">
                  <summary className="cursor-pointer text-sm font-semibold">Архивные счета ({archivedAccounts.length})</summary>
                  <div className="mt-3 divide-y divide-zinc-100 dark:divide-white/[0.06]">
                    {archivedAccounts.map((account) => <button key={account.id} onClick={() => setSelectedAccount(account)} className="flex w-full items-center justify-between py-3 text-sm"><span>{account.name}</span><span>{formatMoney(account.balance, account.currency)}</span></button>)}
                  </div>
                </details>
              )}
            </>
          )}

          {false && (
            <>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <MetricCard label="Доходы" value={formatMoney(operationKpi.income)} icon={<ArrowDownLeft size={18} />} positive />
                <MetricCard label="Расходы" value={formatMoney(operationKpi.expense)} icon={<ArrowUpRight size={18} />} />
                <MetricCard label="Чистый поток" value={formatMoney(operationKpi.net)} icon={<TrendingUp size={18} />} positive={operationKpi.net >= 0} />
              </div>
              <Card>
                <div className="flex flex-wrap items-center gap-2">
                  <button onClick={() => setPeriodPreset("today")} className={`h-9 rounded-lg px-3 text-xs ${periodPreset === "today" ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>Сегодня</button>
                  <button onClick={() => setPeriodPreset("month")} className={`h-9 rounded-lg px-3 text-xs ${periodPreset === "month" ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>Текущий месяц</button>
                  <button onClick={() => setPeriodPreset("last_month")} className={`h-9 rounded-lg px-3 text-xs ${periodPreset === "last_month" ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>Прошлый месяц</button>
                  <button onClick={() => setPeriodPreset("year")} className={`h-9 rounded-lg px-3 text-xs ${periodPreset === "year" ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>Год</button>
                  <button onClick={() => setPeriodPreset("custom")} className={`h-9 rounded-lg px-3 text-xs ${periodPreset === "custom" ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}><CalendarDays className="mr-1 inline" size={13} />Период</button>
                  {periodPreset === "custom" && <><input type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-transparent px-2 text-xs dark:border-white/[0.08]" /><span className="text-xs text-zinc-500">—</span><input type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-transparent px-2 text-xs dark:border-white/[0.08]" /></>}
                </div>
                <div className="mt-4 grid gap-2 lg:grid-cols-[minmax(180px,1fr)_repeat(3,minmax(130px,auto))]">
                  <label className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 dark:border-white/[0.08]"><Search size={14} className="text-zinc-400" /><input value={transactionSearch} onChange={(event) => setTransactionSearch(event.target.value)} placeholder="Поиск по операции, сумме..." className="min-w-0 flex-1 bg-transparent text-xs outline-none" /></label>
                  <select value={kindFilter} onChange={(event) => setKindFilter(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все типы</option><option value="income">Доход</option><option value="expense">Расход</option><option value="transfer">Перевод</option></select>
                  <select value={accountFilter} onChange={(event) => setAccountFilter(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все счета</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>
                  <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все категории</option>{sortedCategories.map((category) => <option key={category.id} value={category.name}>{category.parent_id ? "— " : ""}{category.name}</option>)}</select>
                </div>
              </Card>
              {selectedTransactions.length > 0 && (
                <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-violet-500/30 bg-[#17171b] px-3 py-2 text-white shadow-2xl md:left-[calc(50%+115px)]">
                  <span className="mr-1 text-xs">Выбрано: {selectedTransactions.length}</span>
                  <button onClick={() => bulkTransactionAction("category")} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs">Назначить категорию</button>
                  <button onClick={() => bulkTransactionAction("account")} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs">Перенести</button>
                  <button onClick={() => bulkTransactionAction("delete")} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs">Удалить</button>
                </div>
              )}
              <Card>
                {Object.entries(paginatedTransactions.reduce<Record<string, Transaction[]>>((groups, transaction) => {
                  const key = new Date(transaction.date).toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
                  groups[key] = [...(groups[key] || []), transaction];
                  return groups;
                }, {})).map(([date, dayTransactions]) => (
                  <div key={date} className="mb-4 last:mb-0">
                    <div className="mb-1 flex items-center justify-between rounded-lg bg-zinc-100 px-3 py-2 text-xs dark:bg-white/[0.04]">
                      <span className="font-medium">{date}</span>
                      <span className="font-semibold text-rose-500">−{formatMoney(dayTransactions.filter((item) => item.kind === "expense").reduce((sum, item) => sum + Math.abs(item.amount), 0))}</span>
                    </div>
                    <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                      {dayTransactions.map((transaction) => (
                        <div key={transaction.id} className={`flex items-center gap-3 py-3 ${!transaction.category ? "rounded-lg bg-amber-500/[0.06] px-2" : ""}`}>
                          <input type="checkbox" checked={selectedTransactions.includes(transaction.id)} onChange={(event) => setSelectedTransactions((current) => event.target.checked ? [...current, transaction.id] : current.filter((id) => id !== transaction.id))} className="accent-violet-600" />
                          <button onClick={() => openTransactionEditor(transaction)} className={`grid h-10 w-10 place-items-center rounded-xl ${transaction.kind === "income" ? "bg-emerald-500/10 text-emerald-500" : transaction.kind === "transfer" ? "bg-zinc-500/10 text-zinc-500" : "bg-rose-500/10 text-rose-500"}`}>{transaction.kind === "income" ? <ArrowDownLeft size={18} /> : transaction.kind === "transfer" ? <ArrowLeftRight size={18} /> : <ArrowUpRight size={18} />}</button>
                          <button onClick={() => openTransactionEditor(transaction)} className="min-w-0 flex-1 text-left"><div className="truncate text-sm font-medium">{transaction.title}</div><div className="truncate text-xs text-zinc-500">{transaction.category || "Категория не назначена"} · {transaction.account_id == null ? "Счёт не указан" : accountNameById.get(transaction.account_id)}{transaction.comment ? ` · ${transaction.comment}` : ""}</div></button>
                          <div className={`text-sm font-semibold ${transaction.kind === "income" ? "text-emerald-500" : transaction.kind === "transfer" ? "text-zinc-500" : "text-zinc-950 dark:text-zinc-100"}`}>{transaction.kind === "income" ? "+" : transaction.kind === "expense" ? "−" : "↔"}{formatMoney(Math.abs(transaction.amount))}</div>
                          <button onClick={() => deleteTransaction(transaction)} className="text-zinc-400 hover:text-rose-500" aria-label="Удалить"><Trash2 size={15} /></button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
                {filteredTransactions.length === 0 && <div className="py-10 text-center text-sm text-zinc-500">Операций по выбранным фильтрам нет</div>}
                {operationPageCount > 1 && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4 dark:border-white/[0.06]">
                    <span className="text-xs text-zinc-500">
                      {(currentOperationPage - 1) * operationPageSize + 1}–{Math.min(currentOperationPage * operationPageSize, filteredTransactions.length)} из {filteredTransactions.length}
                    </span>
                    <div className="flex items-center gap-1">
                      <button onClick={() => setOperationPage((page) => Math.max(1, page - 1))} disabled={currentOperationPage === 1} className="h-8 rounded-lg border border-zinc-200 px-3 text-xs disabled:opacity-40 dark:border-white/[0.08]">Назад</button>
                      {operationPageNumbers.map((page) => (
                        <button key={page} onClick={() => setOperationPage(page)} aria-current={page === currentOperationPage ? "page" : undefined} className={`h-8 min-w-8 rounded-lg px-2 text-xs ${page === currentOperationPage ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>{page}</button>
                      ))}
                      <button onClick={() => setOperationPage((page) => Math.min(operationPageCount, page + 1))} disabled={currentOperationPage === operationPageCount} className="h-8 rounded-lg border border-zinc-200 px-3 text-xs disabled:opacity-40 dark:border-white/[0.08]">Далее</button>
                    </div>
                  </div>
                )}
              </Card>
            </>
          )}

          {false && (
            <Card>
              <CardHeader title="Инвестиционный портфель" subtitle={formatMoney(summary.portfolio)} />
              <div className="mt-5 space-y-3">
                {assets.map((asset) => {
                  const profit = (asset.current_price - asset.avg_price) * asset.quantity;
                  return <div key={asset.id} className="flex items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-lg text-[11px] font-bold" style={{ color: asset.color, backgroundColor: `${asset.color}18` }}>{asset.symbol.slice(0, 3)}</div><div className="min-w-0 flex-1"><div className="text-sm font-medium">{asset.symbol}</div><div className="text-xs text-zinc-500">{asset.quantity} шт.</div></div><div className="text-right"><div className="text-sm font-medium">{formatMoney(asset.quantity * asset.current_price)}</div><div className={`text-xs ${profit >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{profit >= 0 ? "+" : ""}{formatMoney(profit)}</div></div></div>;
                })}
                {assets.length === 0 && <div className="py-10 text-center text-sm text-zinc-500">Активов пока нет</div>}
              </div>
            </Card>
          )}

          {false && (
            <div className="grid gap-5 lg:grid-cols-2">
              <Card>
                <CardHeader title="Категории" subtitle="Категории и вложенные подкатегории" />
                <div className="mt-4 space-y-2">
                  {categories.map((category) => (
                    <div key={category.id} className={`flex items-center gap-3 rounded-lg border border-zinc-100 px-3 py-2 dark:border-white/[0.06] ${category.parent_id ? "ml-6" : ""}`}>
                      <span className="h-3 w-3 rounded-full" style={{ backgroundColor: category.color }} />
                      <span className="flex-1 text-sm">{category.name}</span>
                      <button onClick={() => deleteCategory(category)} className="text-zinc-400 hover:text-rose-500"><Trash2 size={14} /></button>
                    </div>
                  ))}
                  {categories.length === 0 && <p className="text-sm text-zinc-500">Категорий пока нет</p>}
                  <button onClick={() => setCategoryModalOpen(true)} className="mt-2 flex h-9 items-center gap-2 rounded-lg bg-violet-600 px-3 text-sm text-white"><Plus size={15} />Создать категорию</button>
                </div>
              </Card>
              <Card>
                <CardHeader title="Экспорт данных" subtitle="Скачать операции или счета в CSV" />
                <div className="mt-5 flex flex-wrap gap-2">
                  <button onClick={exportTransactions} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.08]"><Download size={15} />Экспорт операций</button>
                  <button onClick={exportAccounts} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.08]"><Download size={15} />Экспорт счетов</button>
                </div>
              </Card>
            </div>
          )}
          {false && null}
        </div>
      </main>

      {transactionModalOpen && !pendingCategoryAssignment && (
        <Modal title={editingTransaction ? "Редактировать операцию" : "Новая операция"} close={() => { setTransactionModalOpen(false); setEditingTransaction(null); setTransactionAmountInput(""); setTransferDebtType("none"); }}>
          <form onSubmit={saveTransaction} autoComplete="off" className="space-y-4">
            <input type="hidden" name="kind" value={transactionKind} />
            <div className="grid grid-cols-3 gap-2">
              {([
                { kind: "income", label: "Доход", icon: <ArrowDownLeft size={15} />, selected: "border-emerald-600 bg-emerald-600 text-white" },
                { kind: "expense", label: "Расход", icon: <ArrowUpRight size={15} />, selected: "border-rose-600 bg-rose-600 text-white" },
                { kind: "transfer", label: "Перевод", icon: <ArrowLeftRight size={15} />, selected: "border-sky-600 bg-sky-600 text-white" },
              ] as const).map((option) => (
                <button
                  key={option.kind}
                  type="button"
                  disabled={Boolean(editingTransaction && option.kind === "transfer")}
                  aria-pressed={transactionKind === option.kind}
                  onClick={() => {
                    setTransactionKind(option.kind);
                    if (option.kind === "transfer") setTransferDebtType("none");
                  }}
                  className={`flex h-10 items-center justify-center gap-2 rounded-lg border text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${transactionKind === option.kind ? option.selected : "border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50 dark:border-white/[0.09] dark:bg-[#18181b] dark:text-zinc-300 dark:hover:bg-white/[0.06]"}`}
                >
                  {option.icon}{option.label}
                </button>
              ))}
            </div>
            {transactionKind !== "transfer" && <label className="block text-xs text-zinc-500">Название или контрагент<input name="title" required autoComplete="off" defaultValue={editingTransaction?.title} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm outline-none dark:border-white/[0.09]" /></label>}
            <div className="grid grid-cols-2 gap-3">
              <label className="text-xs text-zinc-500">Сумма
                <div className="mt-1.5 flex h-10 overflow-hidden rounded-lg border border-zinc-200 dark:border-white/[0.09]">
                  <input name="amount" required type="text" inputMode="decimal" autoComplete="off" value={transactionAmountInput} onChange={(event) => setTransactionAmountInput(event.target.value)} placeholder="Например: 1500 + 350 * 2" className="min-w-0 flex-1 bg-transparent px-3 text-sm outline-none" />
                  <button type="button" aria-label="Подставить рассчитанную сумму" disabled={calculatedTransactionAmount === null} onClick={() => calculatedTransactionAmount !== null && setTransactionAmountInput(calculatedTransactionAmount.toFixed(2))} className="border-l border-zinc-200 px-3 text-sm font-medium text-violet-600 disabled:text-zinc-400 dark:border-white/[0.09]">=</button>
                </div>
                {calculatedTransactionAmount !== null && <span className="mt-1 block text-xs text-zinc-400">Результат: {formatMoney(calculatedTransactionAmount)}</span>}
              </label>
              <label className="text-xs text-zinc-500">Дата и время<input name="date" type="datetime-local" required defaultValue={editingTransaction ? new Date(editingTransaction.date).toISOString().slice(0, 16) : new Date().toISOString().slice(0, 16)} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
            </div>
            {transactionKind === "transfer" ? (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-zinc-500">С какого счёта<select name="from_account_id" required defaultValue={primaryAccount?.id ?? activeAccounts[0]?.id ?? ""} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
                  <label className="text-xs text-zinc-500">На какой счёт<select name="to_account_id" required defaultValue={activeAccounts.find((account) => account.id !== primaryAccount?.id)?.id ?? activeAccounts[1]?.id ?? ""} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
                </div>
                <label className="block text-xs text-zinc-500">Курс перевода (если валюты отличаются)<input name="rate" type="number" min="0.000001" step="0.000001" defaultValue="1" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
                <div>
                  <span className="text-xs text-zinc-500">Дополнительно</span>
                  <div className="mt-1.5 grid grid-cols-3 gap-2">
                    {([
                      ["none", "Без долга"],
                      ["debt", "Это долг"],
                      ["repayment", "Возврат долга"],
                    ] as const).map(([value, label]) => (
                      <button key={value} type="button" aria-pressed={transferDebtType === value} onClick={() => setTransferDebtType(value)} className={`h-9 rounded-lg border px-2 text-xs ${transferDebtType === value ? "border-violet-600 bg-violet-600 text-white" : "border-zinc-200 text-zinc-600 dark:border-white/[0.09] dark:text-zinc-300"}`}>{label}</button>
                    ))}
                  </div>
                </div>
                {transferDebtType !== "none" && <label className="block text-xs text-zinc-500">Счёт долга<select name="debt_account_id" required className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"><option value="">Выберите счёт</option>{activeAccounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>}
              </>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-zinc-500">Счёт<select name="account_id" defaultValue={editingTransaction ? editingTransaction.account_id ?? "" : primaryAccount?.id ?? ""} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"><option value="">Не указан</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select></label>
                  <label className="text-xs text-zinc-500">Категория<input name="category" list="transaction-category-options" autoComplete="off" defaultValue={editingTransaction?.category || ""} placeholder="Начните вводить категорию" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /><datalist id="transaction-category-options">{categorySuggestions.map((category) => <option key={category.id} value={category.name} />)}</datalist></label>
                </div>
                <label className="block text-xs text-zinc-500">Комментарий или заметка<input name="comment" autoComplete="off" defaultValue={editingTransaction?.comment || ""} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
                <label className="block text-xs text-zinc-500">Теги, через запятую<input name="tags" autoComplete="off" defaultValue={editingTransaction?.tags || ""} placeholder="#оплата, семья" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
              </>
            )}
            {transactionSaveError && <p role="alert" className="text-sm text-rose-500">{transactionSaveError}</p>}
            <button type="submit" disabled={transactionSaving} className="h-10 w-full rounded-lg bg-violet-600 text-sm font-medium text-white disabled:cursor-wait disabled:opacity-60">{transactionSaving ? "Сохранение..." : editingTransaction ? "Сохранить изменения" : "Добавить операцию"}</button>
          </form>
        </Modal>
      )}

      {pendingCategoryAssignment && (
        <Modal title="Подтвердите присвоение категории" close={() => void confirmCategoryAssignment(false)}>
          <p className="text-sm leading-6">
            Присвоить всем операциям «{pendingCategoryAssignment.title}» категорию «{pendingCategoryAssignment.category}»?
          </p>
          <p className="mt-2 text-xs text-zinc-500">Будут обновлены только совпадающие импортированные операции без категории.</p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => void confirmCategoryAssignment(false)} className="h-10 rounded-lg border border-zinc-200 text-sm dark:border-white/[0.09]">Нет</button>
            <button type="button" onClick={() => void confirmCategoryAssignment(true)} className="h-10 rounded-lg bg-violet-600 text-sm font-medium text-white hover:bg-violet-500">Да</button>
          </div>
        </Modal>
      )}

      {categoryModalOpen && (
        <Modal title="Новая категория" close={() => setCategoryModalOpen(false)}>
          <form onSubmit={saveCategory} autoComplete="off" className="space-y-4">
            <label className="block text-xs text-zinc-500">Название<input name="name" required autoComplete="off" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
            <label className="block text-xs text-zinc-500">Родительская категория<select name="parent_id" value={categoryParentId} onChange={(event) => {
              const parentId = event.target.value;
              setCategoryParentId(parentId);
              const parent = categories.find((category) => String(category.id) === parentId);
              setCategoryColor(parent?.color || "#7c3aed");
            }} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"><option value="">Основная категория</option>{sortedCategories.filter((category) => !category.parent_id).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <div>
              <label htmlFor="category-color" className="text-xs text-zinc-500">Цвет{categoryParentId ? " (наследуется от родителя)" : ""}</label>
              <div className="mt-1.5 flex items-center gap-3">
                <input id="category-color" name="color" type="color" disabled={Boolean(categoryParentId)} value={categoryColor} onChange={(event) => setCategoryColor(event.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-zinc-200 bg-transparent p-1 disabled:cursor-not-allowed disabled:opacity-60 dark:border-white/[0.09]" />
                <div className="flex flex-wrap gap-2">
                  {categoryColors.map((color) => (
                    <button key={color} type="button" disabled={Boolean(categoryParentId)} aria-label={`Выбрать цвет ${color}`} aria-pressed={categoryColor === color} onClick={() => setCategoryColor(color)} className={`h-6 w-6 rounded-full border disabled:cursor-not-allowed disabled:opacity-50 ${categoryColor === color ? "ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-[#121216]" : "border-black/10"}`} style={{ backgroundColor: color }} />
                  ))}
                </div>
              </div>
            </div>
            {categoryParentId && <p className="-mt-2 text-xs text-zinc-500">Цвет подкатегории автоматически совпадёт с цветом родительской категории.</p>}
            {categorySaveError && <p role="alert" className="text-sm text-rose-500">{categorySaveError}</p>}
            <button type="submit" className="h-10 w-full rounded-lg bg-violet-600 text-sm font-medium text-white">Создать категорию</button>
          </form>
          <div className="mt-6 border-t border-zinc-200 pt-4 dark:border-white/[0.08]">
            <h3 className="mb-3 text-sm font-semibold">Категории</h3>
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {sortedCategories.filter((category) => !category.parent_id).map((parent) => (
                <div key={parent.id} className="rounded-lg border border-zinc-200 p-3 dark:border-white/[0.08]">
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: parent.color }} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{parent.name}</span>
                    <button type="button" onClick={() => void deleteCategory(parent)} className="text-zinc-400 hover:text-rose-500" aria-label={`Удалить категорию ${parent.name}`}><Trash2 size={14} /></button>
                  </div>
                  {sortedCategories.filter((category) => category.parent_id === parent.id).map((child) => (
                    <div key={child.id} className="ml-5 mt-2 flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: child.color }} />
                      <span className="min-w-0 flex-1 truncate text-sm text-zinc-500">{child.name}</span>
                      <button type="button" onClick={() => void deleteCategory(child)} className="text-zinc-400 hover:text-rose-500" aria-label={`Удалить категорию ${child.name}`}><Trash2 size={13} /></button>
                    </div>
                  ))}
                </div>
              ))}
              {sortedCategories.filter((category) => category.parent_id && !categories.some((item) => item.id === category.parent_id)).map((category) => (
                <div key={category.id} className="flex items-center gap-2 rounded-lg border border-zinc-200 p-3 dark:border-white/[0.08]">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: category.color }} />
                  <span className="min-w-0 flex-1 truncate text-sm">{category.name}</span>
                  <button type="button" onClick={() => void deleteCategory(category)} className="text-zinc-400 hover:text-rose-500" aria-label={`Удалить категорию ${category.name}`}><Trash2 size={14} /></button>
                </div>
              ))}
              {categories.length === 0 && <p className="py-4 text-center text-sm text-zinc-500">Категорий пока нет</p>}
            </div>
          </div>
        </Modal>
      )}

      {accountModalOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && setAccountModalOpen(false)}>
          <form onSubmit={saveAccount} autoComplete="off" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-white/[0.08] dark:bg-[#121216]">
            <div className="mb-5 flex items-center justify-between"><h2 className="font-semibold">{editingAccount ? "Редактировать счёт" : "Новый счёт"}</h2><button type="button" onClick={() => setAccountModalOpen(false)} aria-label="Закрыть" className="text-zinc-500"><X size={18} /></button></div>
            <div className="space-y-4">
              <label className="block text-xs text-zinc-500">Название счета<input name="name" required autoComplete="off" defaultValue={editingAccount?.name} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm outline-none focus:border-violet-500 dark:border-white/[0.09]" /></label>
              <label className="block text-xs text-zinc-500">Банк или организация<input name="bank" autoComplete="off" placeholder="Введите название банка" defaultValue={editingAccount?.bank} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm outline-none focus:border-violet-500 dark:border-white/[0.09]" /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-zinc-500">Вид счёта<select name="account_type" defaultValue={editingAccount?.account_type || "Карта"} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"><option value="Карта">Карта</option><option value="Накопительный счёт">Накопительный счёт</option><option value="Вклад">Вклад</option><option value="Кредитный счёт">Кредитный счёт</option><option value="Наличные">Наличные</option><option value="Займы">Займы</option>{editingAccount && !["Карта", "Накопительный счёт", "Вклад", "Кредитный счёт", "Наличные", "Займы"].includes(editingAccount.account_type) && <option value={editingAccount.account_type}>{editingAccount.account_type}</option>}</select></label>
                <label className="text-xs text-zinc-500">Валюта<select name="currency" defaultValue={editingAccount?.currency || "RUB"} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"><option value="RUB">Рубль (RUB)</option><option value="USD">Доллар (USD)</option><option value="EUR">Евро (EUR)</option><option value="CNY">Юань (CNY)</option></select></label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-zinc-500">Текущая сумма<input name="balance" required type="number" step="0.01" autoComplete="off" defaultValue={editingAccount?.balance ?? 0} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm outline-none dark:border-white/[0.09]" /></label>
                <div>
                  <label htmlFor="account-color" className="text-xs text-zinc-500">Цвет счёта</label>
                  <div className="mt-1.5 flex h-10 items-center gap-2">
                    <input id="account-color" name="color" type="color" value={accountColor} onChange={(event) => setAccountColor(event.target.value)} className="h-10 w-12 cursor-pointer rounded-lg border border-zinc-200 bg-transparent p-1 dark:border-white/[0.09]" />
                    <div className="flex flex-wrap gap-1.5">
                      {accountColors.map((color) => (
                        <button key={color} type="button" aria-label={`Выбрать цвет ${color}`} aria-pressed={accountColor === color} onClick={() => setAccountColor(color)} className={`h-5 w-5 rounded-full border ${accountColor === color ? "ring-2 ring-violet-500 ring-offset-2 dark:ring-offset-[#121216]" : "border-black/10"}`} style={{ backgroundColor: color }} />
                      ))}
                    </div>
                  </div>
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm"><input name="include_in_total" type="checkbox" className="accent-violet-600" defaultChecked={editingAccount ? editingAccount.include_in_total : true} />Учитывать в общем балансе</label>
              <label className="flex items-center gap-2 text-sm"><input name="is_liquid" type="checkbox" className="accent-violet-600" defaultChecked={editingAccount?.is_liquid || false} />Ликвидный счёт</label>
              <label className="flex items-center gap-2 text-sm">
                <input name="is_primary" type="checkbox" className="accent-violet-600" defaultChecked={editingAccount?.is_primary || false} disabled={Boolean(primaryAccount && primaryAccount.id !== editingAccount?.id)} />
                Это основной счёт
                {primaryAccount && primaryAccount.id !== editingAccount?.id && <span className="text-xs text-zinc-500">(сначала снимите отметку с «{primaryAccount.name}»)</span>}
              </label>
              <label className="block text-xs text-zinc-500">Заметки<textarea name="notes" autoComplete="off" defaultValue={editingAccount?.notes || ""} rows={3} className="mt-1.5 w-full rounded-lg border border-zinc-200 bg-transparent p-3 text-sm outline-none dark:border-white/[0.09]" /></label>
            </div>
            {accountSaveError && <p role="alert" className="mt-3 text-sm text-rose-500">{accountSaveError}</p>}
            <button type="submit" disabled={accountSaving} className="mt-5 h-10 w-full rounded-lg bg-violet-600 text-sm font-medium text-white hover:bg-violet-500 disabled:cursor-wait disabled:opacity-60">{accountSaving ? "Сохранение..." : editingAccount ? "Сохранить" : "Добавить счёт"}</button>
          </form>
        </div>
      )}

      {transferModalOpen && (
        <Modal title="Перевод между счетами" close={() => setTransferModalOpen(false)}>
          <form onSubmit={handleTransfer} autoComplete="off" className="space-y-4">
            <div className="grid grid-cols-2 gap-3"><label className="text-xs text-zinc-500">Откуда<select name="from" required className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">{activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label><label className="text-xs text-zinc-500">Куда<select name="to" required className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">{activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label></div>
            <div className="grid grid-cols-2 gap-3"><label className="text-xs text-zinc-500">Сумма<input name="amount" required type="number" min="0.01" step="0.01" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label><label className="text-xs text-zinc-500">Курс конвертации<input name="rate" type="number" min="0.000001" step="0.000001" defaultValue="1" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label></div>
            <button type="submit" className="h-10 w-full rounded-lg bg-violet-600 text-sm font-medium text-white">Выполнить перевод</button>
          </form>
        </Modal>
      )}

      {reconcileModalOpen && (
        <Modal title="Сверить баланс" close={() => setReconcileModalOpen(false)}>
          <form onSubmit={reconcile} autoComplete="off" className="space-y-4">
            <label className="block text-xs text-zinc-500">Счёт<select name="account" required className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">{activeAccounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
            <label className="block text-xs text-zinc-500">Реальный остаток<input name="real_balance" required type="number" step="0.01" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
            <button type="submit" className="h-10 w-full rounded-lg bg-violet-600 text-sm font-medium text-white">Сверить и создать корректировку</button>
          </form>
        </Modal>
      )}

      {selectedAccount && (
        <div className="fixed inset-0 z-40" onMouseDown={(event) => event.target === event.currentTarget && setSelectedAccount(null)}>
          <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onMouseDown={() => setSelectedAccount(null)} />
          <aside className="absolute right-0 top-0 h-full w-full max-w-lg overflow-y-auto border-l border-zinc-200 bg-white p-5 shadow-2xl dark:border-white/[0.08] dark:bg-[#111114]">
            <div className="flex items-start justify-between"><div><div className="flex items-center gap-2"><h2 className="text-lg font-semibold">{selectedAccount.name}</h2>{selectedAccount.is_primary && <span className="rounded-full bg-amber-500/10 px-2 py-1 text-[10px] text-amber-600 dark:text-amber-400">Основной</span>}</div><p className="mt-1 text-xs text-zinc-500">{selectedAccount.bank} · {selectedAccount.account_type}</p></div><button onClick={() => setSelectedAccount(null)} className="text-zinc-500"><X size={18} /></button></div>
            <div className="mt-6">
              <p className="text-xs text-zinc-500">Текущий баланс</p><p className="mt-1 text-3xl font-semibold">{formatMoney(selectedAccount.balance, selectedAccount.currency)}</p>
              <div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-emerald-500/[0.07] p-3"><p className="text-xs text-zinc-500">Приход за текущий месяц</p><p className="mt-1 font-semibold text-emerald-500">{formatMoney(selectedAccountMonthTransactions.filter((t) => t.kind === "income").reduce((sum, t) => sum + Math.abs(t.amount), 0), selectedAccount.currency)}</p></div><div className="rounded-xl bg-rose-500/[0.07] p-3"><p className="text-xs text-zinc-500">Расход за текущий месяц</p><p className="mt-1 font-semibold text-rose-500">{formatMoney(selectedAccountMonthTransactions.filter((t) => t.kind === "expense").reduce((sum, t) => sum + Math.abs(t.amount), 0), selectedAccount.currency)}</p></div></div>
            </div>
            <section className="mt-6 rounded-2xl border border-zinc-200 p-4 dark:border-white/[0.08]">
              <h3 className="text-sm font-semibold">Баланс за последние 30 дней</h3>
              <BalanceChart data={accountBalanceChart} color={selectedAccount.color} currency={selectedAccount.currency} dark={dark} />
            </section>
            <section className="mt-6">
              <div className="flex items-center justify-between gap-3">
                <div><h3 className="text-sm font-semibold">Импорты выписок</h3><p className="mt-1 text-xs text-zinc-500">PDF-выписки будут привязаны к этому счёту</p></div>
                <label className="flex h-9 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-violet-600 px-3 text-sm font-medium text-white">
                  <ArrowDownLeft size={15} />Загрузить
                  <input type="file" accept=".pdf,application/pdf" className="hidden" onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) void importStatement(file, selectedAccount.id);
                    event.currentTarget.value = "";
                  }} />
                </label>
              </div>
              {statementStatus && <p role="status" className="mt-3 text-xs text-zinc-500">{statementStatus}</p>}
              <div className="mt-2 divide-y divide-zinc-100 dark:divide-white/[0.06]">
                {statementImportsLoading && <p className="py-3 text-xs text-zinc-500">Загрузка списка импортов...</p>}
                {!statementImportsLoading && statementImports.map((statement) => (
                  <div key={statement.id} className="flex items-center gap-3 py-3">
                    <div className="min-w-0 flex-1"><p className="truncate text-sm">{statement.file_name}</p><p className="mt-1 text-xs text-zinc-500">{new Date(statement.imported_at).toLocaleString("ru-RU")} · добавлено {statement.created} из {statement.parsed}</p></div>
                    <button onClick={() => void deleteStatementImport(statement)} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-rose-500/10 hover:text-rose-500" aria-label={`Удалить импорт ${statement.file_name}`} title="Удалить импорт"><Trash2 size={15} /></button>
                  </div>
                ))}
                {!statementImportsLoading && statementImports.length === 0 && <p className="py-3 text-xs text-zinc-500">Выписки ещё не загружались</p>}
              </div>
            </section>
            <div className="mt-6"><h3 className="text-sm font-semibold">Заметки</h3><p className="mt-2 whitespace-pre-wrap text-sm text-zinc-500">{selectedAccount.notes || "Заметок нет"}</p></div>
            <div className="mt-6 flex flex-wrap gap-2">
              <button onClick={() => { setEditingAccount(selectedAccount); setAccountColor(selectedAccount.color || "#8b5cf6"); setAccountSaveError(""); setAccountModalOpen(true); }} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">Редактировать</button>
              <button onClick={() => toggleArchive(selectedAccount)} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">{selectedAccount.archived ? "Вернуть из архива" : "Архивировать"}</button>
              <button onClick={() => deleteAccount(selectedAccount)} className="h-9 rounded-lg border border-rose-500/30 px-3 text-sm text-rose-500">Удалить</button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

function BalanceChart({ data, color, currency, dark }: { data: { date: string; balance: number }[]; color: string; currency: string; dark: boolean }) {
  const [selectedIndex, setSelectedIndex] = useState(Math.max(data.length - 1, 0));
  if (data.length === 0) return <p className="py-8 text-center text-xs text-zinc-500">Недостаточно данных для графика</p>;

  const left = 74;
  const right = 590;
  const top = 14;
  const bottom = 184;
  const values = data.map((item) => item.balance);
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const padding = Math.max((maximum - minimum) * 0.12, 1);
  const scaleMinimum = minimum - padding;
  const scaleMaximum = maximum + padding;
  const points = data.map((item, index) => ({
    ...item,
    x: left + (data.length === 1 ? 0 : (index / (data.length - 1)) * (right - left)),
    y: bottom - ((item.balance - scaleMinimum) / (scaleMaximum - scaleMinimum)) * (bottom - top),
  }));
  const selectedPoint = points[Math.min(selectedIndex, points.length - 1)];
  const linePoints = points.map((point) => `${point.x},${point.y}`).join(" ");
  const ticks = [0, 1, 2].map((index) => scaleMaximum - ((scaleMaximum - scaleMinimum) * index) / 2);
  const tickColor = dark ? "#52525b" : "#e4e4e7";
  const textColor = dark ? "#a1a1aa" : "#71717a";
  const axisFormat = new Intl.NumberFormat("ru-RU", { notation: "compact", maximumFractionDigits: 1 });
  const dateIndexes = [...new Set([0, Math.floor((data.length - 1) / 4), Math.floor((data.length - 1) / 2), Math.floor(((data.length - 1) * 3) / 4), data.length - 1])];

  const selectPointFromPointer = (event: React.PointerEvent<SVGRectElement>) => {
    const svg = event.currentTarget.ownerSVGElement;
    const matrix = svg?.getScreenCTM();
    if (!svg || !matrix) return;
    const pointer = svg.createSVGPoint();
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    const x = pointer.matrixTransform(matrix.inverse()).x;
    const index = Math.round(((x - left) / (right - left)) * (data.length - 1));
    setSelectedIndex(Math.max(0, Math.min(index, data.length - 1)));
  };

  return (
    <div>
      <svg role="group" aria-label="График баланса за последние 30 дней" viewBox="0 0 600 220" className="mt-3 h-56 w-full">
        {ticks.map((value, index) => {
          const y = top + ((bottom - top) * index) / 2;
          return (
            <g key={index}>
              <line x1={left} x2={right} y1={y} y2={y} stroke={tickColor} strokeDasharray="3 4" />
              <text x={left - 8} y={y + 4} textAnchor="end" fill={textColor} fontSize="10">{axisFormat.format(value)}</text>
            </g>
          );
        })}
        <polygon points={`${linePoints} ${right},${bottom} ${left},${bottom}`} fill={color} fillOpacity="0.1" />
        <polyline points={linePoints} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <line x1={selectedPoint.x} x2={selectedPoint.x} y1={top} y2={bottom} stroke={color} strokeDasharray="3 4" strokeOpacity="0.7" />
        {points.map((point, index) => (
          <circle key={point.date} cx={point.x} cy={point.y} r={index === selectedIndex ? 5 : 2} fill={color}>
            <title>{point.date}: {formatMoney(point.balance, currency)}</title>
          </circle>
        ))}
        <text x={selectedPoint.x} y={Math.max(top + 13, selectedPoint.y - 12)} textAnchor={selectedIndex < 3 ? "start" : selectedIndex > points.length - 4 ? "end" : "middle"} fill={color} fontSize="11" fontWeight="600">{formatMoney(selectedPoint.balance, currency)}</text>
        {dateIndexes.map((index) => {
          const point = points[index];
          return <text key={point.date} x={point.x} y={bottom + 20} textAnchor={index === 0 ? "start" : index === data.length - 1 ? "end" : "middle"} fill={textColor} fontSize="10">{point.date}</text>;
        })}
        <text x={right} y={top - 2} textAnchor="end" fill={textColor} fontSize="10">{currency}</text>
        <rect
          x={left}
          y={top}
          width={right - left}
          height={bottom - top}
          fill="transparent"
          className="cursor-ew-resize outline-none focus:stroke-violet-500"
          stroke="transparent"
          strokeWidth="2"
          role="slider"
          aria-label="Выбрать дату на графике баланса"
          aria-valuemin={0}
          aria-valuemax={data.length - 1}
          aria-valuenow={Math.min(selectedIndex, data.length - 1)}
          aria-valuetext={`${selectedPoint.date}: ${formatMoney(selectedPoint.balance, currency)}`}
          tabIndex={0}
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            selectPointFromPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.buttons === 1) selectPointFromPointer(event);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
              event.preventDefault();
              setSelectedIndex((index) => Math.max(0, index - 1));
            } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
              event.preventDefault();
              setSelectedIndex((index) => Math.min(data.length - 1, index + 1));
            } else if (event.key === "Home") {
              event.preventDefault();
              setSelectedIndex(0);
            } else if (event.key === "End") {
              event.preventDefault();
              setSelectedIndex(data.length - 1);
            }
          }}
        />
      </svg>
      <div className="flex items-center justify-between gap-3 text-xs text-zinc-500">
        <span>{selectedPoint.date}</span>
        <span className="font-semibold text-zinc-800 dark:text-zinc-100">{formatMoney(selectedPoint.balance, currency)}</span>
      </div>
    </div>
  );
}

function Modal({ title, close, children }: { title: string; close: () => void; children: React.ReactNode }) {
  return <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && close()}><div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-white/[0.08] dark:bg-[#121216]"><div className="mb-5 flex items-center justify-between"><h2 className="font-semibold">{title}</h2><button type="button" onClick={close} className="text-zinc-500"><X size={18} /></button></div>{children}</div></div>;
}

function NavItem({ icon, label, active = false, onClick }: { icon: React.ReactNode; label: string; active?: boolean; onClick: () => void }) {
  return <button onClick={onClick} className={`flex h-11 w-full items-center gap-3 rounded-xl px-3 text-sm transition ${active ? "bg-[#10a37f]/[0.10] font-semibold text-[#10a37f]" : "text-[#747982] hover:bg-[#f5f6f7] hover:text-[#202226] dark:hover:bg-white/[0.05] dark:hover:text-zinc-100"}`}>{icon}<span>{label}</span></button>;
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-[18px] border border-[#eaecf0] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,.02)] dark:border-white/[0.07] dark:bg-[#111114]">{children}</div>;
}

function CardHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return <div><h2 className="text-sm font-semibold">{title}</h2><p className="mt-1 text-xs text-zinc-500">{subtitle}</p></div>;
}

function MetricCard({ label, value, detail, detailTone, tone, featuredTone = "positive", icon, positive = false, featured = false }: { label: string; value: string; detail?: string; detailTone?: "positive" | "negative"; tone?: "positive" | "negative"; featuredTone?: "positive" | "negative"; icon: React.ReactNode; positive?: boolean; featured?: boolean }) {
  const toneClass = (valueTone?: "positive" | "negative") => valueTone === "positive"
    ? "text-emerald-500"
    : valueTone === "negative" ? "text-rose-500" : "";
  const featuredColor = featuredTone === "negative"
    ? "border-rose-500 bg-rose-500"
    : "border-[#10a37f] bg-[#10a37f]";
  return <div className={`rounded-[18px] border p-4 shadow-[0_1px_2px_rgba(16,24,40,.02)] ${featured ? `${featuredColor} text-white` : "border-[#eaecf0] bg-white dark:border-white/[0.07] dark:bg-[#111114]"}`}><div className="flex items-center justify-between"><span className={`text-xs ${featured ? "text-white/75" : "text-zinc-500"}`}>{label}</span><div className={`grid h-8 w-8 place-items-center rounded-lg ${featured ? "bg-white/15 text-white" : positive ? "bg-[#10a37f]/10 text-[#10a37f]" : "bg-rose-500/10 text-rose-500 dark:bg-white/[0.05]"}`}>{icon}</div></div><div className={`mt-3 text-[22px] font-semibold tracking-tight ${featured ? "" : toneClass(tone)}`}>{value}</div>{detail && <div className={`mt-1 text-[11px] ${featured ? "text-white/75" : toneClass(detailTone) || "text-zinc-500"}`}>{detail}</div>}</div>;
}

export default App;
