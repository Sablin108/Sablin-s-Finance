import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Download,
  Eye,
  EyeOff,
  Filter,
  GripVertical,
  LayoutDashboard,
  Maximize2,
  Moon,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  Settings,
  Sun,
  Target,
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
  ComposedChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  Cell,
  Legend,
  ReferenceLine,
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
  kind: "income" | "expense" | "investment" | "both";
};

type StatementImport = {
  id: number;
  file_name: string;
  imported_at: string;
  parsed: number;
  created: number;
  skipped: number;
  period_start: string | null;
  period_end: string | null;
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
  interest_rate: number | null;
  interest_basis: "daily" | "minimum";
  credit_amount: number | null;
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
  recent_operations?: {
    id: string;
    account_name: string;
    date: string;
    description: string;
    instrument_id: string;
    amount: number;
    currency: string;
  }[];
  total_value_rub: number;
  total_yield_rub: number;
  total_cost_rub: number;
};

type BrokerOperation = {
  id: string;
  account_id: string;
  account_name: string;
  date: string;
  description: string;
  instrument_id: string;
  amount: number;
  currency: string;
};

type GoalTransaction = {
  id: string;
  date: string;
  amount: number;
  kind: "contribution" | "withdrawal";
  comment: string;
};

type Goal = {
  id: string;
  name: string;
  target: number;
  currency: "RUB" | "USD";
  deadline: string;
  linkedType: "manual" | "account" | "broker";
  linkedId: string;
  startValue: number;
  color: string;
  icon: "home" | "trip" | "car" | "shield" | "target";
  createdAt: string;
  completedAt: string | null;
  archived: boolean;
  transactions: GoalTransaction[];
};

type BudgetCategoryPlan = {
  monthly: number;
  reserveYear: number;
  mandatory: boolean;
  includeInIncomeTotal: boolean;
};

type BudgetPlans = Record<string, Record<string, BudgetCategoryPlan>>;

type AppDataKey = "goals" | "budget_plans" | "monthly_budget" | "confirmed_no_spend_days";
type AppDataSettings = {
  goals: Goal[];
  budget_plans: BudgetPlans;
  monthly_budget: number | null;
  confirmed_no_spend_days: string[];
};
type AppDataResponse = {
  settings: AppDataSettings;
  initialized: Record<AppDataKey, boolean>;
};

const appDataStorageKeys: Record<AppDataKey, string> = {
  goals: "sablins-finance-goals",
  budget_plans: "sablins-finance-budget-plans",
  monthly_budget: "sablins-finance-monthly-budget-rub",
  confirmed_no_spend_days: "sablins-finance-confirmed-no-spend-days",
};

const appDataSettingLabels: Record<AppDataKey, string> = {
  goals: "цели",
  budget_plans: "планы бюджета",
  monthly_budget: "месячный лимит расходов",
  confirmed_no_spend_days: "отметки дней без расходов",
};

function appDataConflictWarning(conflicts: AppDataKey[]) {
  const labels = conflicts.map((key) => appDataSettingLabels[key]).join(", ");
  return `В браузере и SQLite различаются настройки: ${labels}. Приложение использует данные из SQLite, а старая копия браузера сохранена. Если данные в приложении верны, выберите «Оставить SQLite и удалить копию».`;
}

function parseGoals(value: unknown): Goal[] {
  if (!Array.isArray(value) || value.some((goal) => typeof goal !== "object" || goal === null || Array.isArray(goal))) {
    throw new Error("Список целей имеет неверный формат");
  }
  return value as Goal[];
}

function parseBudgetPlans(value: unknown): BudgetPlans {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Планы бюджета имеют неверный формат");
  }
  const parsed: BudgetPlans = {};
  Object.entries(value).forEach(([year, yearPlans]) => {
    if (typeof yearPlans !== "object" || yearPlans === null || Array.isArray(yearPlans)) {
      throw new Error(`Планы бюджета за ${year} год имеют неверный формат`);
    }
    const categoryPlans: Record<string, BudgetCategoryPlan> = {};
    Object.entries(yearPlans).forEach(([categoryId, value]) => {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw new Error(`План категории ${categoryId} имеет неверный формат`);
      }
      const plan = value as Record<string, unknown>;
      if (
        typeof plan.monthly !== "number" || !Number.isFinite(plan.monthly) || plan.monthly < 0
        || typeof plan.reserveYear !== "number" || !Number.isFinite(plan.reserveYear) || plan.reserveYear < 0
        || typeof plan.mandatory !== "boolean"
        || plan.includeInIncomeTotal !== undefined && typeof plan.includeInIncomeTotal !== "boolean"
      ) {
        throw new Error(`План категории ${categoryId} содержит некорректные значения`);
      }
      categoryPlans[categoryId] = {
        monthly: plan.monthly,
        reserveYear: plan.reserveYear,
        mandatory: plan.mandatory,
        includeInIncomeTotal: plan.includeInIncomeTotal !== false,
      };
    });
    parsed[year] = categoryPlans;
  });
  return parsed;
}

function parseConfirmedNoSpendDays(value: unknown): string[] {
  if (!Array.isArray(value) || value.some((day) =>
    typeof day !== "string"
    || !/^\d{4}-\d{2}-\d{2}$/.test(day)
    || !Number.isFinite(Date.parse(`${day}T00:00:00Z`))
    || new Date(`${day}T00:00:00Z`).toISOString().slice(0, 10) !== day
  )) {
    throw new Error("Список подтверждённых дней имеет неверный формат");
  }
  return value as string[];
}

const operationPageSize = 30;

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

let financialAmountsHidden = false;

const formatMoney = (value: number, currency = "RUB") =>
  financialAmountsHidden
    ? `•••• ${currency === "RUB" ? "₽" : currency === "USD" ? "$" : currency}`
    : new Intl.NumberFormat("ru-RU", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
const visibleMoneySign = (sign: string) => financialAmountsHidden ? "" : sign;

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

const spendingHeatmapColor = (value: number, maximum: number) => {
  const ratio = maximum > 0 ? Math.max(0, Math.min(1, value / maximum)) : 0;
  const from = ratio <= 0.5 ? [16, 163, 127] : [234, 179, 8];
  const to = ratio <= 0.5 ? [234, 179, 8] : [244, 63, 94];
  const progress = ratio <= 0.5 ? ratio * 2 : (ratio - 0.5) * 2;
  const channels = from.map((channel, index) => Math.round(channel + (to[index] - channel) * progress));
  return `rgb(${channels[0]}, ${channels[1]}, ${channels[2]})`;
};

const isUncategorizedTransaction = (transaction: Transaction) =>
  !transaction.category || transaction.category === "Без категории";

const accountGroup = (account: Account) => {
  const type = account.account_type.toLowerCase();
  if (type.includes("кредит") || type.includes("займ") || type.includes("ипотек")) return "Кредиты и долги";
  if (type.includes("вклад") || type.includes("накоп")) return "Накопления и вклады";
  return "Дебетовые и наличные";
};

const isInterestBearingAccount = (accountType: string) =>
  /накоп|вклад|кредит/i.test(accountType);

const isCreditAccount = (accountType: string) =>
  /кредит/i.test(accountType);

const isSavingsAccount = (accountType: string) =>
  /накоп|вклад/i.test(accountType);

const isLiquidAccountType = (accountType: string) =>
  /карта|накоп|налич/i.test(accountType);

const getCreditRepayment = (account: Account) => {
  if (!account.credit_amount || account.credit_amount <= 0) return null;
  const amount = Math.max(0, account.credit_amount - Math.abs(account.balance));
  return {
    amount,
    percentage: Math.min(100, amount / account.credit_amount * 100),
  };
};

const creditRepaymentLabel = (account: Account) => {
  const repayment = getCreditRepayment(account);
  return repayment
    ? `${Math.round(repayment.percentage)}% погашено · ${formatMoney(repayment.amount, account.currency)}`
    : null;
};

const formatShortDate = (value: string) =>
  new Date(value).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });

function App() {
  const [dark, setDark] = useState(true);
  const [privacyMode, setPrivacyMode] = useState(false);
  const [dashboardPeriod, setDashboardPeriod] = useState<"month" | "previous_month" | "year">("month");
  const [calendarSelection, setCalendarSelection] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });
  const [confirmedNoSpendDays, setConfirmedNoSpendDays] = useState<Set<string>>(new Set());
  const [calendarConfirmationError, setCalendarConfirmationError] = useState("");
  const [displayCurrency, setDisplayCurrency] = useState<"RUB" | "USD">("RUB");
  const [usdRate, setUsdRate] = useState<number | null>(null);
  const [usdRateDate, setUsdRateDate] = useState<string | null>(null);
  const [usdRateError, setUsdRateError] = useState("");
  const [monthlyBudget, setMonthlyBudget] = useState<number | null>(null);
  const [monthlyBudgetInput, setMonthlyBudgetInput] = useState("");
  const [monthlyBudgetError, setMonthlyBudgetError] = useState("");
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
  const [accountType, setAccountType] = useState("Карта");
  const [accountLiquid, setAccountLiquid] = useState(true);
  const [accountAdjustmentPrompt, setAccountAdjustmentPrompt] = useState<{ difference: number; currency: string } | null>(null);
  const [accountDisplayMode, setAccountDisplayMode] = useState<"grid" | "grouped">("grid");
  const [collapsedAccountGroups, setCollapsedAccountGroups] = useState<string[]>([]);
  const [accountDeleteTarget, setAccountDeleteTarget] = useState<Account | null>(null);
  const [accountDeleteError, setAccountDeleteError] = useState("");
  const [accountDeleting, setAccountDeleting] = useState(false);
  const [transferModalOpen, setTransferModalOpen] = useState(false);
  const [reconcileModalOpen, setReconcileModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<Account | null>(null);
  const [selectedAccount, setSelectedAccount] = useState<Account | null>(null);
  const [statementImports, setStatementImports] = useState<StatementImport[]>([]);
  const [statementImportsLoading, setStatementImportsLoading] = useState(false);
  const [statementStatus, setStatementStatus] = useState("");
  const [categories, setCategories] = useState<Category[]>([]);
  const [budgetYear, setBudgetYear] = useState(new Date().getFullYear());
  const [budgetTab, setBudgetTab] = useState<"expense" | "income" | "investment">("expense");
  const [budgetPlans, setBudgetPlans] = useState<BudgetPlans>({});
  const [budgetPlansLoaded, setBudgetPlansLoaded] = useState(false);
  const [budgetError, setBudgetError] = useState("");
  const [budgetStatus, setBudgetStatus] = useState("");
  const [budgetExpenseFilter, setBudgetExpenseFilter] = useState<"all" | "overrun" | "mandatory">("all");
  const [fillBudgetPlanConfirmOpen, setFillBudgetPlanConfirmOpen] = useState(false);
  const [collapsedBudgetCategories, setCollapsedBudgetCategories] = useState<number[]>([]);
  const [editingBudgetPlan, setEditingBudgetPlan] = useState<{ categoryId: number; field: "monthly" | "reserveYear"; value: string } | null>(null);
  const [selectedBudgetCell, setSelectedBudgetCell] = useState<{ categoryId: number; month: number } | null>(null);
  const budgetMatrixScrollRef = useRef<HTMLDivElement>(null);
  const [budgetMatrixFullscreen, setBudgetMatrixFullscreen] = useState(false);
  const [analyticsYear, setAnalyticsYear] = useState(new Date().getFullYear());
  const [analyticsPeriodMonth, setAnalyticsPeriodMonth] = useState<number | "all">("all");
  const [analyticsCompare, setAnalyticsCompare] = useState(false);
  const [analyticsDetailView, setAnalyticsDetailView] = useState<"subcategories" | "trend">("subcategories");
  const [analyticsTrendCategoryId, setAnalyticsTrendCategoryId] = useState<number | null>(null);
  const [analyticsOperationFilter, setAnalyticsOperationFilter] = useState<{
    label: string;
    startDate: string;
    endDate: string;
    categoryNames?: string[];
    expenseClass?: "mandatory" | "optional";
  } | null>(null);
  const [incomeSourceCategoryId, setIncomeSourceCategoryId] = useState<number | "all">("all");
  const [selectedExpenseParentId, setSelectedExpenseParentId] = useState<number | null>(null);
  const [transactionModalOpen, setTransactionModalOpen] = useState(false);
  const [editingTransaction, setEditingTransaction] = useState<Transaction | null>(null);
  const [transactionSaveError, setTransactionSaveError] = useState("");
  const [transactionKind, setTransactionKind] = useState<Transaction["kind"]>("expense");
  const [transactionSaving, setTransactionSaving] = useState(false);
  const [transactionAmountInput, setTransactionAmountInput] = useState("");
  const [transactionCategoryInput, setTransactionCategoryInput] = useState("");
  const [transactionTagsInput, setTransactionTagsInput] = useState("");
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
  const [bulkCategoryModalOpen, setBulkCategoryModalOpen] = useState(false);
  const [bulkCategoryInput, setBulkCategoryInput] = useState("");
  const [bulkActionError, setBulkActionError] = useState("");
  const [bulkActionSaving, setBulkActionSaving] = useState(false);
  const [bulkDeleteModalOpen, setBulkDeleteModalOpen] = useState(false);
  const [transactionDeleteTarget, setTransactionDeleteTarget] = useState<Transaction | null>(null);
  const [transactionDeleteError, setTransactionDeleteError] = useState("");
  const [transactionDeleteSaving, setTransactionDeleteSaving] = useState(false);
  const [operationPage, setOperationPage] = useState(1);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [categoryColor, setCategoryColor] = useState("#7c3aed");
  const [categoryParentId, setCategoryParentId] = useState("");
  const [categoryKind, setCategoryKind] = useState<Category["kind"]>("expense");
  const [categorySaveError, setCategorySaveError] = useState("");
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryEditName, setCategoryEditName] = useState("");
  const [categoryEditKind, setCategoryEditKind] = useState<Category["kind"]>("expense");
  const [categoryEditError, setCategoryEditError] = useState("");
  const [categoryUpdating, setCategoryUpdating] = useState(false);
  const [categoryDeleteTarget, setCategoryDeleteTarget] = useState<Category | null>(null);
  const [categoryDeleteError, setCategoryDeleteError] = useState("");
  const [categoryDeleting, setCategoryDeleting] = useState(false);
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
  const [investmentPage, setInvestmentPage] = useState<"portfolio" | "operations">("portfolio");
  const [brokerOperations, setBrokerOperations] = useState<BrokerOperation[]>([]);
  const [brokerOperationsLoading, setBrokerOperationsLoading] = useState(false);
  const [brokerOperationsError, setBrokerOperationsError] = useState("");
  const [brokerOperationsPage, setBrokerOperationsPage] = useState(1);
  const [brokerOperationPeriod, setBrokerOperationPeriod] = useState("all");
  const [brokerOperationFrom, setBrokerOperationFrom] = useState("");
  const [brokerOperationTo, setBrokerOperationTo] = useState("");
  const [brokerOperationKind, setBrokerOperationKind] = useState("all");
  const [brokerOperationAccount, setBrokerOperationAccount] = useState("all");
  const [brokerOperationInstrument, setBrokerOperationInstrument] = useState("all");
  const [brokerOperationSearch, setBrokerOperationSearch] = useState("");
  const [backupBusy, setBackupBusy] = useState(false);
  const [backupMessage, setBackupMessage] = useState("");
  const [backupError, setBackupError] = useState("");
  const backupFileInputRef = useRef<HTMLInputElement>(null);
  const accountFormRef = useRef<HTMLFormElement>(null);
  const accountAdjustmentDecision = useRef<boolean | null>(null);
  const [appDataLoaded, setAppDataLoaded] = useState(false);
  const [appDataError, setAppDataError] = useState("");
  const [appDataWarning, setAppDataWarning] = useState("");
  const [appDataConflicts, setAppDataConflicts] = useState<AppDataKey[]>([]);
  const [appDataConflictModalOpen, setAppDataConflictModalOpen] = useState(false);
  const [appDataConflictError, setAppDataConflictError] = useState("");
  const appDataBaselineRef = useRef<Record<AppDataKey, string>>({
    goals: "[]",
    budget_plans: "{}",
    monthly_budget: "null",
    confirmed_no_spend_days: "[]",
  });
  const appDataSaveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const appDataBootstrapPromiseRef = useRef<Promise<{ data: AppDataResponse; warning: string; conflicts: AppDataKey[] }> | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoal, setEditingGoal] = useState<Goal | null>(null);
  const [selectedGoal, setSelectedGoal] = useState<Goal | null>(null);
  const [goalQuickAmount, setGoalQuickAmount] = useState("");
  const [goalQuickComment, setGoalQuickComment] = useState("");
  const [goalQuickError, setGoalQuickError] = useState("");
  const [goalArchiveView, setGoalArchiveView] = useState(false);
  const [goalDeleteTarget, setGoalDeleteTarget] = useState<Goal | null>(null);
  const [goalForm, setGoalForm] = useState({
    name: "",
    target: "",
    currency: "RUB" as "RUB" | "USD",
    deadline: "",
    linkedType: "manual" as Goal["linkedType"],
    linkedId: "",
    startValue: "",
    color: "#10a37f",
  });

  const hydrateAppData = useCallback((data: AppDataResponse) => {
    const settings: AppDataSettings = {
      goals: parseGoals(data.settings.goals),
      budget_plans: parseBudgetPlans(data.settings.budget_plans),
      monthly_budget: data.settings.monthly_budget,
      confirmed_no_spend_days: parseConfirmedNoSpendDays(data.settings.confirmed_no_spend_days),
    };
    if (
      settings.monthly_budget !== null
      && (!Number.isFinite(settings.monthly_budget) || settings.monthly_budget < 0)
    ) {
      throw new Error("Сохранённый лимит расходов имеет неверный формат");
    }

    appDataBaselineRef.current = {
      goals: JSON.stringify(settings.goals),
      budget_plans: JSON.stringify(settings.budget_plans),
      monthly_budget: JSON.stringify(settings.monthly_budget),
      confirmed_no_spend_days: JSON.stringify(settings.confirmed_no_spend_days),
    };
    setGoals(settings.goals);
    setBudgetPlans(settings.budget_plans);
    setBudgetPlansLoaded(true);
    setMonthlyBudget(settings.monthly_budget);
    setMonthlyBudgetInput(settings.monthly_budget === null ? "" : String(settings.monthly_budget));
    setConfirmedNoSpendDays(new Set(settings.confirmed_no_spend_days));
    setAppDataLoaded(true);
  }, []);

  const persistAppSetting = useCallback((key: AppDataKey, value: AppDataSettings[AppDataKey]) => {
    if (!appDataLoaded) return;
    const serialized = JSON.stringify(value);
    if (appDataBaselineRef.current[key] === serialized) return;

    appDataSaveQueueRef.current = appDataSaveQueueRef.current
      .then(async () => {
        const response = await fetch(`/api/app-data/${key}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ value }),
        });
        const result = await response.json().catch(() => null) as { detail?: string } | null;
        if (!response.ok) {
          throw new Error(result?.detail || `Не удалось сохранить настройку ${key} (ошибка ${response.status})`);
        }
        appDataBaselineRef.current[key] = serialized;
        setAppDataError("");
      })
      .catch((error: unknown) => {
        setAppDataError(error instanceof Error ? error.message : `Не удалось сохранить настройку ${key}`);
      });
  }, [appDataLoaded]);

  useEffect(() => {
    if (!accountModalOpen) return;
    const type = editingAccount?.account_type === "Займы"
      ? "Кредитный счёт"
      : editingAccount?.account_type || "Карта";
    setAccountType(type);
    setAccountLiquid(editingAccount ? editingAccount.is_liquid : isLiquidAccountType(type));
  }, [accountModalOpen, editingAccount]);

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
  const categoryKindById = useMemo(() => {
    const categoriesByName = new Map<string, number>();
    categories.forEach((category) => categoriesByName.set(
      category.name,
      (categoriesByName.get(category.name) || 0) + 1,
    ));
    const kindsByName = new Map<string, Set<"income" | "expense">>();
    transactions.forEach((transaction) => {
      if ((transaction.kind !== "income" && transaction.kind !== "expense") || !transaction.category) return;
      const kinds = kindsByName.get(transaction.category) || new Set<"income" | "expense">();
      kinds.add(transaction.kind);
      kindsByName.set(transaction.category, kinds);
    });
    const result = new Map<number, Category["kind"]>();
    categories.forEach((category) => {
      const usedKinds = kindsByName.get(category.name);
      const uniqueName = categoriesByName.get(category.name) === 1;
      const inferredKind = category.kind === "both" && uniqueName && usedKinds?.size === 1
        ? usedKinds.values().next().value
        : category.kind;
      result.set(category.id, inferredKind || category.kind);
    });
    categories.forEach((parent) => {
      if (result.get(parent.id) !== "both"
        || categoriesByName.get(parent.name) === 1 && kindsByName.has(parent.name)) return;
      const childKinds = new Set(categories
        .filter((category) => category.parent_id === parent.id)
        .map((category) => result.get(category.id))
        .filter((kind): kind is Exclude<Category["kind"], "both"> =>
          kind === "income" || kind === "expense" || kind === "investment"));
      if (childKinds.size === 1) result.set(parent.id, childKinds.values().next().value || "both");
    });
    categories.forEach((category) => {
      if (result.get(category.id) !== "both"
        || categoriesByName.get(category.name) === 1 && kindsByName.has(category.name)
        || category.parent_id === null) return;
      const parent = categories.find((item) => item.id === category.parent_id);
      const parentKind = parent ? result.get(parent.id) : null;
      if (parentKind === "income" || parentKind === "expense" || parentKind === "investment") {
        result.set(category.id, parentKind);
        return;
      }
      const siblingKinds = new Set(categories
        .filter((item) => item.parent_id === category.parent_id && item.id !== category.id)
        .map((item) => result.get(item.id))
        .filter((kind): kind is Exclude<Category["kind"], "both"> =>
          kind === "income" || kind === "expense" || kind === "investment"));
      if (siblingKinds.size === 1) result.set(category.id, siblingKinds.values().next().value || "both");
    });
    return result;
  }, [categories, transactions]);
  const effectiveCategoryKind = (category: Category) => categoryKindById.get(category.id) || category.kind;
  const findCategoryForKind = (name: string, kind: "income" | "expense") =>
    categories.find((category) => category.name === name && effectiveCategoryKind(category) === kind)
    || (kind === "expense"
      ? categories.find((category) => category.name === name && effectiveCategoryKind(category) === "investment")
      : undefined)
    || categories.find((category) => category.name === name && effectiveCategoryKind(category) === "both");
  const currentYearMonthlyBudgetPlan = useMemo(() => {
    const expenseCategories = categories.filter((category) =>
      (categoryKindById.get(category.id) || category.kind) !== "income");
    const leaves = expenseCategories.filter((category) =>
      !expenseCategories.some((child) => child.parent_id === category.id));
    const yearPlans = budgetPlans[String(new Date().getFullYear())] || {};
    const monthlyPlan = leaves.reduce((sum, category) => {
      const plan = yearPlans[String(category.id)];
      return sum + (plan?.monthly || 0) + (plan?.reserveYear || 0) / 12;
    }, 0);
    return Math.round((monthlyPlan + Number.EPSILON) * 100) / 100;
  }, [budgetPlans, categories, categoryKindById]);
  const operationCategoryOptions = sortedCategories.filter(
    (category) => !categories.some((child) => child.parent_id === category.id),
  );
  const categorySuggestions = operationCategoryOptions.filter(
    (category) => effectiveCategoryKind(category) === "both"
      || effectiveCategoryKind(category) === transactionKind
      || transactionKind === "expense" && effectiveCategoryKind(category) === "investment",
  );
  const usedTags = useMemo(() => {
    const seen = new Set<string>();
    return transactions.flatMap((transaction) => (transaction.tags || "").split(","))
      .map((tag) => tag.trim())
      .filter((tag) => {
        const key = tag.toLocaleLowerCase("ru-RU");
        if (!tag || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((left, right) => left.localeCompare(right, "ru"));
  }, [transactions]);
  const assignedTags = transactionTagsInput.split(",").map((tag) => tag.trim()).filter(Boolean);
  const suggestedTags = usedTags.filter((tag) =>
    !assignedTags.some((assigned) => assigned.toLocaleLowerCase("ru-RU") === tag.toLocaleLowerCase("ru-RU")),
  );
  const selectedTransactionKinds = new Set(
    transactions.filter((transaction) => selectedTransactions.includes(transaction.id)).map((transaction) => transaction.kind),
  );
  const selectedTransactionKind = selectedTransactionKinds.size === 1
    ? selectedTransactionKinds.values().next().value
    : null;
  const bulkCategoryOptions = operationCategoryOptions.filter((category) =>
    effectiveCategoryKind(category) === "both"
    || effectiveCategoryKind(category) === selectedTransactionKind
    || selectedTransactionKind === "expense" && effectiveCategoryKind(category) === "investment",
  );
  const calculatedTransactionAmount = useMemo(
    () => evaluateAmountExpression(transactionAmountInput),
    [transactionAmountInput],
  );

  const convertGoalCurrency = (value: number, from: string, to: "RUB" | "USD") => {
    if (from === to) return value;
    if (from === "USD" && to === "RUB") return usdRate ? value * usdRate : value;
    if (from === "RUB" && to === "USD") return usdRate ? value / usdRate : value;
    return value;
  };

  const goalProgress = (goal: Goal) => {
    if (goal.linkedType === "account") {
      const account = accounts.find((item) => item.id === Number(goal.linkedId));
      if (!account) return goal.startValue;
      const linkedBalance = convertGoalCurrency(account.balance, account.currency, goal.currency);
      const adjustments = goal.transactions.reduce(
        (sum, transaction) => sum + (transaction.kind === "contribution" ? transaction.amount : -transaction.amount),
        0,
      );
      return linkedBalance + adjustments;
    }
    if (goal.linkedType === "broker") {
      let linkedBalance = 0;
      if (goal.linkedId === "all") {
        linkedBalance = convertGoalCurrency(brokerPortfolio?.total_value_rub || 0, "RUB", goal.currency);
      } else {
        const brokerAccount = brokerPortfolio?.accounts.find((item) => item.id === goal.linkedId);
        linkedBalance = convertGoalCurrency(brokerAccount?.value_rub || 0, "RUB", goal.currency);
      }
      const adjustments = goal.transactions.reduce(
        (sum, transaction) => sum + (transaction.kind === "contribution" ? transaction.amount : -transaction.amount),
        0,
      );
      return linkedBalance + adjustments;
    }
    return goal.startValue + goal.transactions.reduce(
      (sum, transaction) => sum + (transaction.kind === "contribution" ? transaction.amount : -transaction.amount),
      0,
    );
  };

  const goalMonthlyContributions = (goal: Goal) =>
    goal.transactions
      .filter((transaction) => {
        const date = new Date(transaction.date);
        const now = new Date();
        return transaction.kind === "contribution"
          && date.getFullYear() === now.getFullYear()
          && date.getMonth() === now.getMonth();
      })
      .reduce((sum, transaction) => sum + transaction.amount, 0);

  const goalStatus = (goal: Goal) => {
    const progress = goalProgress(goal);
    const remaining = Math.max(0, goal.target - progress);
    if (!goal.deadline) return { label: "Без дедлайна", tone: "neutral" as const, monthly: null };
    const now = new Date();
    const deadline = new Date(`${goal.deadline}T12:00:00`);
    const months = Math.max(1, Math.ceil((deadline.getTime() - now.getTime()) / (1000 * 60 * 60 * 24 * 30)));
    const monthly = remaining / months;
    const actualMonthly = goal.transactions
      .filter((transaction) => transaction.kind === "contribution")
      .reduce((sum, transaction) => sum + transaction.amount, 0) / 3;
    if (progress >= goal.target) return { label: "Цель достигнута", tone: "positive" as const, monthly };
    if (actualMonthly > monthly * 1.05) return { label: "С опережением", tone: "positive" as const, monthly };
    if (actualMonthly > 0 && actualMonthly < monthly * 0.95) return { label: "Отстаёт", tone: "warning" as const, monthly };
    return { label: "По плану", tone: "plan" as const, monthly };
  };

  const activeGoals = goals.filter((goal) => !goal.archived && !goal.completedAt);
  const archivedGoals = goals.filter((goal) => goal.archived || goal.completedAt);

  const scrollBudgetMatrixToCurrentMonth = () => {
    const container = budgetMatrixScrollRef.current;
    const monthCell = container?.querySelector<HTMLElement>(`[data-budget-month-index="${new Date().getMonth()}"]`);
    if (!container || !monthCell || budgetMatrixFullscreen) return;
    const pinnedLeftColumnsWidth = 650;
    const pinnedRightColumnsWidth = 410;
    const containerBounds = container.getBoundingClientRect();
    const monthBounds = monthCell.getBoundingClientRect();
    const visibleLeft = containerBounds.left + pinnedLeftColumnsWidth;
    const visibleRight = containerBounds.right - pinnedRightColumnsWidth;
    if (monthBounds.right > visibleRight) container.scrollLeft += monthBounds.right - visibleRight;
    else if (monthBounds.left < visibleLeft) container.scrollLeft -= visibleLeft - monthBounds.left;
  };

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  useEffect(() => {
    if (!budgetMatrixFullscreen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setBudgetMatrixFullscreen(false);
    };
    document.addEventListener("keydown", handleEscape);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handleEscape);
      document.body.style.overflow = "";
    };
  }, [budgetMatrixFullscreen]);

  useEffect(() => {
    if (activeNav !== "Бюджет" || budgetTab !== "expense" || budgetYear !== new Date().getFullYear()) return;
    const frame = window.requestAnimationFrame(() => {
      if (budgetMatrixFullscreen) {
        if (budgetMatrixScrollRef.current) budgetMatrixScrollRef.current.scrollLeft = 0;
      } else {
        scrollBudgetMatrixToCurrentMonth();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeNav, budgetTab, budgetYear, budgetMatrixFullscreen, categories.length]);

  useEffect(() => {
    financialAmountsHidden = privacyMode;
  }, [privacyMode]);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/exchange-rate/usd", { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { rate_rub?: number; date?: string; detail?: string } | null;
        if (!response.ok || !body || typeof body.rate_rub !== "number") {
          throw new Error(body?.detail || `Не удалось получить курс ЦБ РФ (ошибка ${response.status})`);
        }
        return { rate_rub: body.rate_rub, date: body.date || null };
      })
      .then((rate) => {
        if (controller.signal.aborted) return;
        setUsdRate(rate.rate_rub);
        setUsdRateDate(rate.date || null);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setUsdRateError(error instanceof Error ? error.message : "Не удалось получить курс ЦБ РФ");
        }
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!appDataBootstrapPromiseRef.current) {
      appDataBootstrapPromiseRef.current = (async () => {
        const response = await fetch("/api/app-data");
        if (!response.ok) throw new Error(`Не удалось загрузить настройки (ошибка ${response.status})`);
        let appData = await response.json() as AppDataResponse;
        const legacy: Partial<AppDataSettings> = {};
        const legacySources: Partial<Record<AppDataKey, string>> = {};
        const warnings: string[] = [];

        const readLegacy = (key: AppDataKey) => {
          try {
            const raw = window.localStorage.getItem(appDataStorageKeys[key]);
            if (raw !== null) legacySources[key] = appDataStorageKeys[key];
            return raw;
          } catch {
            warnings.push("Не удалось прочитать старые данные браузера");
            return null;
          }
        };

        const parseLegacy = <K extends AppDataKey>(
          key: K,
          parse: (raw: string) => AppDataSettings[K],
        ) => {
          const raw = readLegacy(key);
          if (raw === null) return;
          try {
            Object.assign(legacy, { [key]: parse(raw) });
          } catch (error) {
            warnings.push(error instanceof Error ? error.message : `Не удалось прочитать старую настройку ${key}`);
          }
        };

        parseLegacy("goals", (raw) => parseGoals(JSON.parse(raw)));
        parseLegacy("budget_plans", (raw) => parseBudgetPlans(JSON.parse(raw)));
        parseLegacy("monthly_budget", (raw) => {
          const amount = Number(raw);
          if (!Number.isFinite(amount) || amount < 0) throw new Error("Сохранённый лимит расходов имеет неверный формат");
          return amount;
        });
        parseLegacy("confirmed_no_spend_days", (raw) => parseConfirmedNoSpendDays(JSON.parse(raw)));

        const migrationKeys = Object.keys(legacy) as AppDataKey[];
        let conflicts: AppDataKey[] = [];
        if (migrationKeys.length > 0) {
          try {
            const migrationResponse = await fetch("/api/app-data/import-legacy", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(legacy),
            });
            const result = await migrationResponse.json().catch(() => null) as
              (AppDataResponse & { imported: AppDataKey[]; unchanged: AppDataKey[]; conflicts: AppDataKey[]; detail?: string }) | null;
            if (!migrationResponse.ok || !result) {
              throw new Error(result?.detail || `Не удалось перенести старые настройки (ошибка ${migrationResponse.status})`);
            }
            appData = result;
            conflicts = result.conflicts;
            for (const key of [...result.imported, ...result.unchanged]) {
              const storageKey = legacySources[key];
              if (!storageKey) continue;
              try {
                window.localStorage.removeItem(storageKey);
              } catch {
                warnings.push("Не удалось удалить перенесённую копию настроек из браузера");
              }
            }
          } catch (error) {
            warnings.push(error instanceof Error ? error.message : "Не удалось перенести старые настройки");
          }
        }

        if (conflicts.length > 0) {
          warnings.push(appDataConflictWarning(conflicts));
        }
        return { data: appData, warning: warnings.join(". "), conflicts };
      })();
    }

    const bootstrapPromise = appDataBootstrapPromiseRef.current;
    if (!bootstrapPromise) return;
    bootstrapPromise
      .then(({ data, warning, conflicts }) => {
        if (cancelled) return;
        hydrateAppData(data);
        setAppDataWarning(warning);
        setAppDataConflicts(conflicts);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setAppDataError(error instanceof Error ? error.message : "Не удалось загрузить настройки из SQLite");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hydrateAppData]);

  useEffect(() => {
    persistAppSetting("goals", goals);
  }, [appDataLoaded, goals, persistAppSetting]);

  useEffect(() => {
    persistAppSetting("budget_plans", budgetPlans);
  }, [appDataLoaded, budgetPlans, persistAppSetting]);

  useEffect(() => {
    persistAppSetting("monthly_budget", monthlyBudget);
  }, [appDataLoaded, monthlyBudget, persistAppSetting]);

  useEffect(() => {
    persistAppSetting("confirmed_no_spend_days", [...confirmedNoSpendDays].sort());
  }, [appDataLoaded, confirmedNoSpendDays, persistAppSetting]);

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
    if (activeNav !== "Инвестиции" || investmentPage !== "operations" || !brokerConfigured) {
      return;
    }

    const controller = new AbortController();
    setBrokerOperationsLoading(true);
    setBrokerOperationsError("");
    fetch("/api/broker/operations", { signal: controller.signal })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as BrokerOperation[] | { detail?: string } | null;
        if (!response.ok) {
          throw new Error(body && !Array.isArray(body) && body.detail
            ? body.detail
            : `Не удалось загрузить операции портфеля (ошибка ${response.status})`);
        }
        if (!Array.isArray(body)) throw new Error("T-Invest API вернул некорректный список операций");
        return body;
      })
      .then((operations) => {
        if (controller.signal.aborted) return;
        setBrokerOperations(operations);
        setBrokerOperationsPage(1);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setBrokerOperationsError(error instanceof Error ? error.message : "Не удалось загрузить операции портфеля");
      })
      .finally(() => {
        if (!controller.signal.aborted) setBrokerOperationsLoading(false);
      });
    return () => controller.abort();
  }, [activeNav, brokerConfigured, brokerRefreshKey, investmentPage]);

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

  async function refreshAccounts() {
    const response = await fetch("/api/accounts");
    if (response.ok) {
      const updatedAccounts: Account[] = await response.json();
      setAccounts(updatedAccounts);
      setSelectedAccount((current) => current
        ? updatedAccounts.find((account) => account.id === current.id) || current
        : null);
    }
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
      const now = new Date();
      const day = String(now.getDate()).padStart(2, "0");
      const month = String(now.getMonth() + 1).padStart(2, "0");
      const year = now.getFullYear();
      link.download = `Sablin_Finance_Backup (${day}.${month}.${year}).json`;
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
    if (!window.confirm("Импорт заменит все текущие финансовые данные, включая цели, бюджеты и отметки календаря. Продолжить?")) return;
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
        fetch("/api/app-data"),
      ]);
      if (dataResponses.some((item) => !item.ok)) {
        throw new Error("Данные импортированы, но интерфейс не смог обновить их. Перезагрузите страницу.");
      }
      const [summaryData, transactionsData, assetsData, accountsData, categoriesData, appData] = await Promise.all(
        dataResponses.map((item) => item.json()),
      );
      setSummary(summaryData);
      setTransactions(transactionsData);
      setAssets(assetsData);
      setAccounts(accountsData);
      setCategories(categoriesData);
      hydrateAppData(appData as AppDataResponse);
      setAppDataError("");
      setAppDataWarning("");
      setAppDataConflicts([]);
      setAppDataConflictError("");
      setSelectedAccount(null);
      setStatementImports([]);
      setBackupMessage("Данные из резервной копии восстановлены. Токен T-Invest не входит в копию и остаётся локальным.");
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : "Не удалось импортировать резервную копию");
    } finally {
      setBackupBusy(false);
    }
  }

  function keepSqliteAndRemoveLegacyCopies() {
    const failedKeys: AppDataKey[] = [];
    const errors: string[] = [];
    for (const key of appDataConflicts) {
      try {
        window.localStorage.removeItem(appDataStorageKeys[key]);
      } catch (error: unknown) {
        failedKeys.push(key);
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }

    if (failedKeys.length > 0) {
      const labels = failedKeys.map((key) => appDataSettingLabels[key]).join(", ");
      setAppDataConflicts(failedKeys);
      setAppDataWarning(appDataConflictWarning(failedKeys));
      setAppDataConflictError(`Не удалось удалить браузерную копию для настроек «${labels}»: ${errors.join("; ")}`);
      return;
    }

    setAppDataConflicts([]);
    setAppDataWarning("");
    setAppDataConflictError("");
    setAppDataConflictModalOpen(false);
  }

  async function saveAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAccountSaving(true);
    setAccountSaveError("");
    const form = new FormData(event.currentTarget);
    const newBalance = Number(form.get("balance"));
    const balanceChanged = editingAccount !== null && Math.abs(newBalance - editingAccount.balance) > 1e-9;
    if (balanceChanged && accountAdjustmentDecision.current === null) {
      setAccountAdjustmentPrompt({
        difference: newBalance - (editingAccount?.balance || 0),
        currency: editingAccount?.currency || "RUB",
      });
      setAccountSaving(false);
      return;
    }
    const createAdjustment = balanceChanged && accountAdjustmentDecision.current === true;
    accountAdjustmentDecision.current = null;
    setAccountAdjustmentPrompt(null);
    const payload = {
      name: String(form.get("name")),
      bank: String(form.get("bank")),
      account_type: accountType,
      balance: newBalance,
      currency: String(form.get("currency")),
      color: String(form.get("color")),
      include_in_total: form.get("include_in_total") === "on",
      is_liquid: accountLiquid,
      is_primary: form.get("is_primary") === "on",
      notes: String(form.get("notes") || ""),
      interest_rate: String(form.get("interest_rate") || "").trim() === ""
        ? null
        : Number(form.get("interest_rate")),
      interest_basis: String(form.get("interest_basis") || "daily"),
      credit_amount: String(form.get("credit_amount") || "").trim() === ""
        ? null
        : Number(form.get("credit_amount")),
      ...(createAdjustment ? { create_adjustment: true } : {}),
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
      const body = await response.json() as Account | { account: Account; transaction: Transaction };
      const saved = "account" in body ? body.account : body;
      setAccounts((current) => editingAccount
        ? current.map((account) => account.id === saved.id ? saved : saved.is_primary ? { ...account, is_primary: false } : account)
        : [...current.map((account) => saved.is_primary ? { ...account, is_primary: false } : account), saved]);
      if (selectedAccount?.id === saved.id) setSelectedAccount(saved);
      setEditingAccount(null);
      setAccountModalOpen(false);
      if ("transaction" in body) {
        setTransactions((current) => [body.transaction, ...current]);
        openTransactionEditor(body.transaction);
      }
      refreshSummary();
    } catch (error) {
      setAccountSaveError(error instanceof Error ? `Ошибка соединения: ${error.message}` : "Не удалось связаться с сервером");
    } finally {
      setAccountSaving(false);
    }
  }

  function resolveAccountAdjustment(create: boolean) {
    accountAdjustmentDecision.current = create;
    setAccountAdjustmentPrompt(null);
    accountFormRef.current?.requestSubmit();
  }

  async function deleteAccount(account: Account) {
    setAccountDeleteError("");
    setAccountDeleting(true);
    try {
      const response = await fetch(`/api/accounts/${account.id}`, { method: "DELETE" });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(body?.detail || `Не удалось удалить счёт (ошибка ${response.status})`);
      }
      setAccounts((current) => current.filter((item) => item.id !== account.id));
      setTransactions((current) => current.filter((transaction) => transaction.account_id !== account.id));
      setSelectedAccount(null);
      setAccountDeleteTarget(null);
      refreshSummary();
    } catch (error) {
      setAccountDeleteError(error instanceof Error ? error.message : "Не удалось связаться с сервером");
    } finally {
      setAccountDeleting(false);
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
      const result = await response.json() as { account: Account; transaction: Transaction | null };
      setAccounts((current) => current.map((account) => account.id === result.account.id ? result.account : account));
      if (result.transaction) {
        setTransactions((current) => [result.transaction!, ...current]);
        openTransactionEditor(result.transaction);
      }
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
    setTransactionCategoryInput(transaction.category || "");
    setTransactionTagsInput(transaction.tags || "");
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
      await Promise.all([refreshAccounts(), refreshSummary()]);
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
    setTransactionDeleteError("");
    setTransactionDeleteSaving(true);
    try {
      const response = await fetch(`/api/transactions/${transaction.id}`, { method: "DELETE" });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(error?.detail || `Не удалось удалить операцию (ошибка ${response.status})`);
      }
      setTransactions((current) => current.filter((item) => transaction.transfer_group_id
        ? item.transfer_group_id !== transaction.transfer_group_id
        : item.id !== transaction.id));
      setSelectedTransactions((current) => current.filter((id) =>
        transaction.transfer_group_id ? !transactions.some((item) => item.transfer_group_id === transaction.transfer_group_id && item.id === id) : id !== transaction.id,
      ));
      setTransactionDeleteTarget(null);
      await Promise.all([refreshAccounts(), refreshSummary()]);
    } catch (error) {
      setTransactionDeleteError(error instanceof Error ? error.message : "Не удалось удалить операцию");
    } finally {
      setTransactionDeleteSaving(false);
    }
  }

  async function bulkTransactionAction(action: "delete" | "category") {
    if (selectedTransactions.length === 0) return;
    if (action === "category" && transactions.some((transaction) =>
      selectedTransactions.includes(transaction.id) && transaction.kind === "transfer",
    )) {
      setBulkActionError("Сначала снимите выбор с переводов — им нельзя назначить категорию.");
      return;
    }
    if (action === "category" && !bulkCategoryInput) {
      setBulkActionError("Выберите категорию");
      return;
    }
    setBulkActionError("");
    setBulkActionSaving(true);
    try {
      const payload: { ids: number[]; category?: string } = { ids: selectedTransactions };
      if (action === "category") payload.category = bulkCategoryInput;
      const response = await fetch(action === "delete" ? "/api/transactions/bulk-delete" : "/api/transactions/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(error?.detail || `Не удалось выполнить массовое действие (ошибка ${response.status})`);
      }
      if (action === "delete") {
        const fresh = await fetch("/api/transactions");
        if (!fresh.ok) throw new Error(`Не удалось обновить список операций (ошибка ${fresh.status})`);
        setTransactions(await fresh.json());
        setBulkDeleteModalOpen(false);
        await Promise.all([refreshAccounts(), refreshSummary()]);
      } else {
        setTransactions((current) => current.map((transaction) =>
          selectedTransactions.includes(transaction.id) ? { ...transaction, category: bulkCategoryInput } : transaction,
        ));
        setBulkCategoryModalOpen(false);
      }
      setSelectedTransactions([]);
      setBulkCategoryInput("");
    } catch (error) {
      setBulkActionError(error instanceof Error ? error.message : "Не удалось выполнить массовое действие");
    } finally {
      setBulkActionSaving(false);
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
      kind: parent?.kind || categoryKind,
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

  function openCategoryEditor(category: Category) {
    setEditingCategory(category);
    setCategoryEditName(category.name);
    setCategoryEditKind(effectiveCategoryKind(category));
    setCategoryEditError("");
  }

  async function updateCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingCategory) return;
    setCategoryEditError("");
    setCategoryUpdating(true);
    const oldName = editingCategory.name;
    const newName = categoryEditName.trim();
    try {
      const response = await fetch(`/api/categories/${editingCategory.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: newName, kind: categoryEditKind }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(error?.detail || `Не удалось изменить категорию (ошибка ${response.status})`);
      }
      const saved = await response.json() as Category;
      setCategories((current) => current.map((category) =>
        category.id === saved.id
          ? saved
          : category.parent_id === saved.id
            ? { ...category, kind: saved.kind }
            : category,
      ));
      setTransactions((current) => current.map((transaction) =>
        transaction.category === oldName ? { ...transaction, category: saved.name } : transaction,
      ));
      setCategoryFilter((current) => current === oldName ? saved.name : current);
      setBulkCategoryInput((current) => current === oldName ? saved.name : current);
      setTransactionCategoryInput((current) => current === oldName ? saved.name : current);
      setEditingTransaction((current) => current?.category === oldName ? { ...current, category: saved.name } : current);
      setPendingCategoryAssignment((current) => current?.category === oldName
        ? { ...current, category: saved.name, payload: { ...current.payload, category: saved.name } }
        : current);
      setAnalyticsOperationFilter((current) => current?.categoryNames?.includes(oldName)
        ? { ...current, categoryNames: current.categoryNames.map((name) => name === oldName ? saved.name : name) }
        : current);
      setEditingCategory(null);
    } catch (error) {
      setCategoryEditError(error instanceof Error ? error.message : "Не удалось изменить категорию");
    } finally {
      setCategoryUpdating(false);
    }
  }

  async function deleteCategory(category: Category) {
    setCategoryDeleteError("");
    setCategoryDeleting(true);
    try {
      const response = await fetch(`/api/categories/${category.id}`, { method: "DELETE" });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { detail?: string } | null;
        throw new Error(error?.detail || `Не удалось удалить категорию (ошибка ${response.status})`);
      }
      setCategories((current) => current
        .filter((item) => item.id !== category.id)
        .map((item) => item.parent_id === category.id ? { ...item, parent_id: category.parent_id } : item));
      setTransactions((current) => current.map((transaction) =>
        transaction.category === category.name ? { ...transaction, category: "" } : transaction,
      ));
      setCategoryFilter((current) => current === category.name ? "all" : current);
      setCategoryDeleteTarget(null);
    } catch (error) {
      setCategoryDeleteError(error instanceof Error ? error.message : "Не удалось удалить категорию");
    } finally {
      setCategoryDeleting(false);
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
    return ["Дебетовые и наличные", "Накопления и вклады", "Кредиты и долги"]
      .flatMap((name) => groups.has(name) ? [[name, groups.get(name)!] as [string, Account[]]] : []);
  }, [accounts]);
  const accountTotals = useMemo(() => {
    const included = activeAccounts.filter((account) => account.include_in_total);
    return {
      assets: included.reduce((sum, account) => sum + Math.max(account.balance, 0), 0),
      debts: included.reduce((sum, account) => sum + Math.max(-account.balance, 0), 0),
      net: included.reduce((sum, account) => sum + account.balance, 0),
    };
  }, [accounts]);
  const accountLastActivity = useMemo(() => {
    const latestByAccount = new Map<number, string>();
    transactions.forEach((transaction) => {
      if (transaction.account_id == null) return;
      const current = latestByAccount.get(transaction.account_id);
      if (!current || new Date(transaction.date).getTime() > new Date(current).getTime()) {
        latestByAccount.set(transaction.account_id, transaction.date);
      }
    });
    return latestByAccount;
  }, [transactions]);
  const accountNameById = useMemo(
    () => new Map(accounts.map((account) => [account.id, account.name])),
    [accounts],
  );
  const overviewData = useMemo(() => {
    const now = new Date();
    const currentYearStart = new Date(now.getFullYear(), 0, 1);
    const currentMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const selectedMonth = dashboardPeriod === "previous_month"
      ? new Date(now.getFullYear(), now.getMonth() - 1, 1)
      : currentMonthStart;
    const selectedMonthEnd = new Date(selectedMonth.getFullYear(), selectedMonth.getMonth() + 1, 1);
    const selectedPeriodLabel = dashboardPeriod === "year"
      ? `Год ${now.getFullYear()}`
      : selectedMonth.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
    const currentMonthTransactions = transactions.filter((transaction) => {
      const date = new Date(transaction.date);
      return date >= currentMonthStart && date < new Date(now.getFullYear(), now.getMonth() + 1, 1);
    });
    const periodTransactions = transactions.filter((transaction) => {
      const date = new Date(transaction.date);
      return dashboardPeriod === "year"
        ? date >= currentYearStart && date < new Date(now.getFullYear() + 1, 0, 1)
        : date >= selectedMonth && date < selectedMonthEnd;
    });
    const income = periodTransactions
      .filter((transaction) => transaction.kind === "income")
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const expense = periodTransactions
      .filter((transaction) => transaction.kind === "expense")
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const cashFlow = income - expense;
    const currentMonthIncome = currentMonthTransactions
      .filter((transaction) => transaction.kind === "income")
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const currentMonthExpense = currentMonthTransactions
      .filter((transaction) => transaction.kind === "expense")
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const savingsRate = currentMonthIncome > 0
      ? ((currentMonthIncome - currentMonthExpense) / currentMonthIncome) * 100
      : 0;
    const annualTransactions = transactions.filter((transaction) => {
      const date = new Date(transaction.date);
      return date >= currentYearStart && date < new Date(now.getFullYear() + 1, 0, 1);
    });
    const annualIncome = annualTransactions
      .filter((transaction) => transaction.kind === "income")
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const annualExpense = annualTransactions
      .filter((transaction) => transaction.kind === "expense")
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);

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
    const totalAssets = accountAssets + investmentValue;
    const netWorth = totalAssets - liabilities;
    const liquidFunds = accounts
      .filter((account) => account.is_liquid && !account.archived)
      .reduce((sum, account) => sum + account.balance, 0);
    const averageMonthlyExpense = Array.from({ length: 6 }, (_, index) => {
      const monthStart = new Date(now.getFullYear(), now.getMonth() - index - 1, 1);
      const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1);
      return transactions
        .filter((transaction) => {
          const date = new Date(transaction.date);
          return date >= monthStart && date < monthEnd && transaction.kind === "expense";
        })
        .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    }).reduce((sum, value) => sum + value, 0) / 6;
    const fireExpenseStart = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const fireExpense = transactions
      .filter((transaction) => {
        const date = new Date(transaction.date);
        return date >= fireExpenseStart && date <= now && transaction.kind === "expense";
      })
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const fireAverageMonthlyExpense = fireExpense / 12;

    const chartData = Array.from({ length: 12 }, (_, index) => {
      const monthStart = new Date(now.getFullYear(), now.getMonth() - 11 + index, 1);
      const monthEnd = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1);
      const monthTransactions = transactions.filter((transaction) => {
        const date = new Date(transaction.date);
        return date >= monthStart && date < monthEnd;
      });
      return {
        label: monthStart.toLocaleDateString("ru-RU", { month: "short" }).replace(/\.$/, "").replace(/^./, (letter) => letter.toLocaleUpperCase("ru-RU")).slice(0, 3),
        income: monthTransactions
          .filter((transaction) => transaction.kind === "income")
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0),
        expense: monthTransactions
          .filter((transaction) => transaction.kind === "expense")
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0),
        hasIncomeTransactions: monthTransactions.some((transaction) => transaction.kind === "income"),
        hasExpenseTransactions: monthTransactions.some((transaction) => transaction.kind === "expense"),
      };
    });
    const monthlyRangeStart = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    const monthlyRangeEnd = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthlyRangeLabel = monthlyRangeStart.getFullYear() === monthlyRangeEnd.getFullYear()
      ? `${monthlyRangeStart.toLocaleDateString("ru-RU", { month: "long" })} — ${monthlyRangeEnd.toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}`
      : `${monthlyRangeStart.toLocaleDateString("ru-RU", { month: "long", year: "numeric" })} — ${monthlyRangeEnd.toLocaleDateString("ru-RU", { month: "long", year: "numeric" })}`;
    const getTrend = (key: "income" | "expense") => {
      const activeMonths = chartData
        .map((item, index) => ({
          index,
          value: item[key],
          hasTransactions: key === "income" ? item.hasIncomeTransactions : item.hasExpenseTransactions,
        }))
        .filter((month) => month.hasTransactions);
      if (activeMonths.length < 3) return chartData.map(() => null);

      const averageX = activeMonths.reduce((sum, month) => sum + month.index, 0) / activeMonths.length;
      const averageY = activeMonths.reduce((sum, month) => sum + month.value, 0) / activeMonths.length;
      const denominator = activeMonths.reduce((sum, month) => sum + (month.index - averageX) ** 2, 0);
      const slope = denominator
        ? activeMonths.reduce((sum, month) => sum + (month.index - averageX) * (month.value - averageY), 0) / denominator
        : 0;
      return chartData.map((_month, index) => {
        if (!activeMonths.some((month) => month.index === index)) return null;
        return Math.max(0, averageY + slope * (index - averageX));
      });
    };
    const incomeTrend = getTrend("income");
    const expenseTrend = getTrend("expense");
    const monthly = chartData.map((item, index) => ({
      ...item,
      incomeTrend: incomeTrend[index],
      expenseTrend: expenseTrend[index],
    }));

    const expenseByCategory = new Map<string, number>();
    periodTransactions
      .filter((transaction) => transaction.kind === "expense")
      .forEach((transaction) => {
        const category = transaction.category || "Без категории";
        expenseByCategory.set(category, (expenseByCategory.get(category) || 0) + Math.abs(transaction.amount));
      });
    const rankedExpenseCategories = [...expenseByCategory.entries()]
      .map(([name, value], index) => ({
        name,
        value,
        color: "#f43f5e",
      }))
      .sort((left, right) => right.value - left.value);
    const currentMonthExpenseByCategory = new Map<string, number>();
    currentMonthTransactions
      .filter((transaction) => transaction.kind === "expense")
      .forEach((transaction) => {
        const category = transaction.category || "Без категории";
        currentMonthExpenseByCategory.set(category, (currentMonthExpenseByCategory.get(category) || 0) + Math.abs(transaction.amount));
      });
    const expenseCategories = [...currentMonthExpenseByCategory.entries()]
      .map(([name, value]) => ({ name, value, color: "#f43f5e" }))
      .sort((left, right) => right.value - left.value)
      .slice(0, 5);
    const otherCategories = rankedExpenseCategories.slice(5);

    const paceStart = dashboardPeriod === "year" ? currentYearStart : selectedMonth;
    const daysInYear = new Date(now.getFullYear(), 1, 29).getDate() === 29 ? 366 : 365;
    const paceDayCount = dashboardPeriod === "year"
      ? daysInYear
      : new Date(selectedMonth.getFullYear(), selectedMonth.getMonth() + 1, 0).getDate();
    const monthlyPlan = currentYearMonthlyBudgetPlan > 0
      ? currentYearMonthlyBudgetPlan
      : monthlyBudget ?? averageMonthlyExpense;
    const periodBudget = monthlyPlan * (dashboardPeriod === "year" ? 12 : 1);
    const expensesByDate = new Map<string, number>();
    periodTransactions
      .filter((transaction) => transaction.kind === "expense")
      .forEach((transaction) => {
        const key = dateKey(new Date(transaction.date));
        expensesByDate.set(key, (expensesByDate.get(key) || 0) + Math.abs(transaction.amount));
      });
    let runningExpense = 0;
    const pace = Array.from({ length: paceDayCount }, (_, index) => {
      const date = new Date(paceStart.getFullYear(), paceStart.getMonth(), paceStart.getDate() + index);
      runningExpense += expensesByDate.get(dateKey(date)) || 0;
      const dayNumber = index + 1;
      const ideal = (periodBudget * dayNumber) / paceDayCount;
      return {
        dayIndex: dayNumber,
        day: dashboardPeriod === "year" && date.getDate() === 1
          ? date.toLocaleDateString("ru-RU", { month: "short" })
          : String(dayNumber),
        isToday: dateKey(date) === dateKey(now),
        isElapsed: date <= now,
        actual: date <= now ? runningExpense : null,
        ideal,
      };
    });
    const paceTodayDayIndex = pace.find((item) => item.isToday)?.dayIndex ?? null;
    const paceActual = [...pace].reverse().find((item) => item.isElapsed)?.actual ?? 0;
    const paceOverBudget = paceActual > periodBudget;
    const paceComparedPlan = [...pace].reverse().find((item) => item.isElapsed);
    const paceAbovePlan = paceComparedPlan !== undefined && paceComparedPlan.actual !== null
      ? paceComparedPlan.actual > paceComparedPlan.ideal
      : false;
    const paceYAxisStep = Math.max(1000, Math.ceil(Math.max(paceActual, periodBudget) / 4 / 5000) * 5000);
    const paceYAxisMax = Math.max(paceYAxisStep, Math.ceil(Math.max(paceActual, periodBudget) / paceYAxisStep) * paceYAxisStep);
    const paceYAxisTicks = Array.from(
      { length: Math.floor(paceYAxisMax / paceYAxisStep) + 1 },
      (_, index) => index * paceYAxisStep,
    );

    const calendarIsYear = calendarSelection === "year";
    const calendarMonthParts = calendarSelection.split("-").map(Number);
    const selectedCalendarMonth = calendarIsYear
      ? currentMonthStart
      : new Date(calendarMonthParts[0], calendarMonthParts[1] - 1, 1);
    const calendarStart = calendarIsYear ? currentYearStart : selectedCalendarMonth;
    const calendarEnd = calendarIsYear
      ? new Date(now.getFullYear() + 1, 0, 1)
      : new Date(selectedCalendarMonth.getFullYear(), selectedCalendarMonth.getMonth() + 1, 1);
    const calendarLabel = calendarIsYear
      ? `За календарный год ${now.getFullYear()}`
      : selectedCalendarMonth.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
    const calendarStartKey = dateKey(calendarStart);
    const calendarEndKey = dateKey(calendarEnd);
    const calendarTransactions = transactions.filter((transaction) => {
      const key = transaction.date.slice(0, 10);
      return key >= calendarStartKey && key < calendarEndKey;
    });
    const todayKey = dateKey(now);
    const firstTransactionDate = transactions.reduce<string | null>((firstDate, transaction) => {
      const key = transaction.date.slice(0, 10);
      return firstDate === null || key < firstDate ? key : firstDate;
    }, null);
    const expenseDateKeys = new Set(
      transactions
        .filter((transaction) => transaction.kind === "expense")
        .map((transaction) => transaction.date.slice(0, 10)),
    );
    const noExpenseStreakLengths = new Map<string, number>();
    if (firstTransactionDate !== null && firstTransactionDate <= todayKey) {
      let streak: string[] = [];
      const saveStreak = () => {
        streak.forEach((key) => noExpenseStreakLengths.set(key, streak.length));
        streak = [];
      };
      for (let date = new Date(`${firstTransactionDate}T00:00:00`); dateKey(date) <= todayKey; date.setDate(date.getDate() + 1)) {
        const key = dateKey(date);
        if (expenseDateKeys.has(key)) {
          saveStreak();
        } else {
          streak.push(key);
        }
      }
      saveStreak();
    }
    const calendarDayCount = calendarIsYear
      ? daysInYear
      : new Date(selectedCalendarMonth.getFullYear(), selectedCalendarMonth.getMonth() + 1, 0).getDate();
    const calendarOffset = (calendarStart.getDay() + 6) % 7;
    const calendarDays = Array.from({ length: calendarDayCount }, (_, index) => {
      const date = new Date(calendarStart.getFullYear(), calendarStart.getMonth(), calendarStart.getDate() + index);
      const key = dateKey(date);
      const dayTransactions = calendarTransactions.filter((transaction) => transaction.date.slice(0, 10) === key);
      const hasExpenseTransactions = dayTransactions.some((transaction) => transaction.kind === "expense");
      const expense = dayTransactions
        .filter((transaction) => transaction.kind === "expense")
        .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
      const outsideActivePeriod = firstTransactionDate === null || key < firstTransactionDate || key > todayKey;
      const confirmationEligible = !outsideActivePeriod && !hasExpenseTransactions && (noExpenseStreakLengths.get(key) || 0) >= 3;
      const status = outsideActivePeriod
        ? "outside"
        : hasExpenseTransactions
          ? "spending"
          : confirmationEligible && !confirmedNoSpendDays.has(key)
            ? "unconfirmed"
            : "no-spend";
      return {
        key,
        day: date.getDate(),
        week: Math.floor((calendarOffset + index) / 7),
        weekday: (calendarOffset + index) % 7,
        expense,
        income: dayTransactions.some((transaction) => transaction.kind === "income"),
        status,
        confirmationEligible,
      };
    });
    const calendarWeekCount = Math.ceil((calendarOffset + calendarDayCount) / 7);
    const maximumDailyExpense = Math.max(...calendarDays.map((day) => day.expense), 0);
    const noSpendDays = calendarDays.filter((day) => day.status === "no-spend").length;
    const recentTransactions = [...transactions]
      .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
      .slice(0, 7);
    const earliestTransactionMonth = transactions.reduce((earliest, transaction) => {
      const date = new Date(transaction.date);
      return Number.isNaN(date.getTime()) || date >= earliest ? earliest : new Date(date.getFullYear(), date.getMonth(), 1);
    }, currentMonthStart);
    const calendarMonthOptions: { value: string; label: string }[] = [];
    for (let date = earliestTransactionMonth; date <= currentMonthStart; date = new Date(date.getFullYear(), date.getMonth() + 1, 1)) {
      calendarMonthOptions.push({
        value: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`,
        label: date.toLocaleDateString("ru-RU", { month: "long", year: "numeric" }),
      });
    }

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

    const previousMonthNetWorth = netWorth - transactions
      .filter((transaction) => {
        const date = new Date(transaction.date);
        return date >= currentMonthStart;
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
      selectedPeriodLabel,
      annualIncome,
      annualExpense,
      annualNet: annualIncome - annualExpense,
      netWorth,
      totalAssets,
      liabilities,
      liquidFunds,
      liquidAndInvestments: liquidFunds + investmentValue,
      investmentValue,
      averageMonthlyExpense,
      fireAverageMonthlyExpense,
      firePercent: fireAverageMonthlyExpense > 0 ? (netWorth / (fireAverageMonthlyExpense * 300)) * 100 : null,
      monthlyPlan,
      runway: averageMonthlyExpense > 0 ? liquidFunds / averageMonthlyExpense : null,
      monthly,
      monthlyRangeLabel,
      expenseCategories,
      otherCategoryNames: otherCategories.map((item) => item.name),
      pace,
      paceTodayDayIndex,
      paceActual,
      paceOverBudget,
      paceAbovePlan,
      paceYAxisMax,
      paceYAxisTicks,
      periodBudget,
      calendarDays,
      calendarOffset,
      calendarWeekCount,
      calendarIsYear,
      calendarLabel,
      calendarMonthOptions,
      maximumDailyExpense,
      noSpendDays,
      recentTransactions,
      netWorthHistory,
      previousChange,
    };
  }, [accounts, assets, brokerPortfolio, calendarSelection, categories, confirmedNoSpendDays, currentYearMonthlyBudgetPlan, dashboardPeriod, monthlyBudget, transactions]);
  const toggleCalendarDayConfirmation = (key: string) => {
    const nextConfirmedDays = new Set(confirmedNoSpendDays);
    if (nextConfirmedDays.has(key)) {
      nextConfirmedDays.delete(key);
    } else {
      nextConfirmedDays.add(key);
    }
    setConfirmedNoSpendDays(nextConfirmedDays);
    setCalendarConfirmationError("");
  };
  const overviewMoney = (value: number) => displayCurrency === "USD" && usdRate
    ? formatMoney(value / usdRate, "USD")
    : formatMoney(value, "RUB");
  const overviewAxisValue = (value: number) => financialAmountsHidden
    ? "••••"
    : new Intl.NumberFormat("ru-RU", {
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(displayCurrency === "USD" && usdRate ? value / usdRate : value);
  function updateMonthlyBudget(value: string) {
    setMonthlyBudgetInput(value);
    setMonthlyBudgetError("");
    if (value.trim() === "") {
      setMonthlyBudget(null);
      return;
    }
    const amount = Number(value);
    if (!Number.isFinite(amount) || amount < 0) {
      setMonthlyBudgetError("Введите неотрицательный лимит расходов");
      return;
    }
    setMonthlyBudget(amount);
  }
  function openExpenseCategory(category: string) {
    setCategoryFilter(category === "Другие категории" ? "__other__" : category === "Без категории" ? "" : category);
    setKindFilter("expense");
    setPeriodPreset("month");
    setAccountFilter("all");
    setTransactionSearch("");
    setOperationPage(1);
    setActiveNav("Операции");
  }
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
      if (categoryFilter === "__other__"
        && !overviewData.otherCategoryNames.includes(transaction.category || "Без категории")) return false;
      if (categoryFilter !== "all" && categoryFilter !== "__other__" && (categoryFilter === ""
        ? !isUncategorizedTransaction(transaction)
        : transaction.category !== categoryFilter)) return false;
      if (search) {
        const haystack = `${transaction.title} ${transaction.comment || ""} ${transaction.tags || ""} ${transaction.category} ${transaction.amount}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    }).sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime());
  }, [transactions, periodPreset, dateFrom, dateTo, kindFilter, accountFilter, categoryFilter, transactionSearch, overviewData.otherCategoryNames]);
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
  const operationPageWindowEnd = operationPageWindowStart + operationPageNumbers.length - 1;
  const filteredBrokerOperations = useMemo(() => {
    const now = new Date();
    let from: Date | null = null;
    let to: Date | null = null;
    if (brokerOperationPeriod === "today") {
      from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      to = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);
    } else if (brokerOperationPeriod === "month") {
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      to = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59);
    } else if (brokerOperationPeriod === "last_month") {
      from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
    } else if (brokerOperationPeriod === "year") {
      from = new Date(now.getFullYear(), 0, 1);
      to = new Date(now.getFullYear(), 11, 31, 23, 59, 59);
    } else if (brokerOperationPeriod === "custom") {
      from = brokerOperationFrom ? new Date(`${brokerOperationFrom}T00:00:00`) : null;
      to = brokerOperationTo ? new Date(`${brokerOperationTo}T23:59:59`) : null;
    }
    const search = brokerOperationSearch.trim().toLocaleLowerCase("ru-RU");
    return brokerOperations.filter((operation) => {
      const date = new Date(operation.date);
      if (from && date < from) return false;
      if (to && date > to) return false;
      if (brokerOperationKind === "income" && operation.amount <= 0) return false;
      if (brokerOperationKind === "expense" && operation.amount >= 0) return false;
      if (brokerOperationKind === "transfer" && operation.amount !== 0) return false;
      if (brokerOperationAccount !== "all" && operation.account_id !== brokerOperationAccount) return false;
      if (brokerOperationInstrument !== "all" && operation.instrument_id !== brokerOperationInstrument) return false;
      if (search && !`${operation.description} ${operation.account_name} ${operation.instrument_id} ${operation.amount}`.toLocaleLowerCase("ru-RU").includes(search)) return false;
      return true;
    }).sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime());
  }, [brokerOperations, brokerOperationPeriod, brokerOperationFrom, brokerOperationTo, brokerOperationKind, brokerOperationAccount, brokerOperationInstrument, brokerOperationSearch]);
  const brokerOperationInstruments = [...new Set(brokerOperations.map((operation) => operation.instrument_id).filter(Boolean))].sort();
  const brokerOperationsPageCount = Math.max(1, Math.ceil(filteredBrokerOperations.length / operationPageSize));
  const currentBrokerOperationsPage = Math.min(brokerOperationsPage, brokerOperationsPageCount);
  const paginatedBrokerOperations = filteredBrokerOperations.slice(
    (currentBrokerOperationsPage - 1) * operationPageSize,
    currentBrokerOperationsPage * operationPageSize,
  );
  const brokerOperationsPageWindowStart = Math.max(1, Math.min(currentBrokerOperationsPage - 2, brokerOperationsPageCount - 4));
  const brokerOperationsPageNumbers = Array.from(
    { length: Math.min(5, brokerOperationsPageCount) },
    (_, index) => brokerOperationsPageWindowStart + index,
  );
  const brokerOperationsPageWindowEnd = brokerOperationsPageWindowStart + brokerOperationsPageNumbers.length - 1;
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [activeNav]);
  useEffect(() => {
    setOperationPage(1);
  }, [periodPreset, dateFrom, dateTo, kindFilter, accountFilter, categoryFilter, transactionSearch]);
  useEffect(() => {
    setBrokerOperationsPage(1);
  }, [brokerOperationPeriod, brokerOperationFrom, brokerOperationTo, brokerOperationKind, brokerOperationAccount, brokerOperationInstrument, brokerOperationSearch]);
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
        setTransactionCategoryInput("");
        setTransactionTagsInput("");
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

  const categoryDeleteCount = categoryDeleteTarget
    ? transactions.filter((transaction) => transaction.category === categoryDeleteTarget.name).length
    : 0;
  const today = new Date();
  const currentMonthLabel = today.toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
  const titleMap: Record<string, string> = {
    "Обзор": "Финансовый обзор",
    "Счета": "Счета",
    "Инвестиции": "Инвестиции",
    "Операции": "Операции",
    "Цели": "Цели",
    "Аналитика": "Аналитика",
    "Настройки": "Настройки",
  };
  const budgetMonthLabels = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
  const budgetYearTransactions = transactions.filter((transaction) => new Date(transaction.date).getFullYear() === budgetYear);
  const isInvestmentCategory = (category: Category) => {
    let current: Category | undefined = category;
    while (current) {
      if (effectiveCategoryKind(current) === "investment" || /инвестиц|брокер|портфел/i.test(current.name)) return true;
      current = current.parent_id === null ? undefined : categories.find((item) => item.id === current?.parent_id);
    }
    return false;
  };
  const investmentCategoryIds = new Set(categories.filter(isInvestmentCategory).map((category) => category.id));
  const expenseCategories = categories.filter((category) =>
    effectiveCategoryKind(category) !== "income");
  const incomeCategories = categories.filter((category) =>
    effectiveCategoryKind(category) !== "expense" && !investmentCategoryIds.has(category.id));
  const investmentCategories = categories.filter((category) => investmentCategoryIds.has(category.id));
  const buildBudgetRows = (items: Category[]) => {
    const itemIds = new Set(items.map((category) => category.id));
    const roots = sortedCategories.filter((category) =>
      (!category.parent_id || !categories.some((item) => item.id === category.parent_id))
      && (itemIds.has(category.id) || items.some((item) => item.parent_id === category.id)));
    return roots.flatMap((category) => {
      const children = sortedCategories.filter((item) => item.parent_id === category.id && itemIds.has(item.id));
      const hasChildren = children.length > 0;
      const rows = [{ category, depth: 0, hasChildren }];
      if (hasChildren && !collapsedBudgetCategories.includes(category.id)) {
        rows.push(...children.map((child) => ({ category: child, depth: 1, hasChildren: false })));
      }
      return rows;
    });
  };
  const expenseBudgetRows = buildBudgetRows(expenseCategories);
  const incomeBudgetRows = buildBudgetRows(incomeCategories);
  const investmentBudgetRows = buildBudgetRows(investmentCategories);
  const getBudgetPlan = (categoryId: number): BudgetCategoryPlan =>
    budgetPlans[String(budgetYear)]?.[String(categoryId)] || { monthly: 0, reserveYear: 0, mandatory: false, includeInIncomeTotal: true };
  const getRowCategoryIds = (category: Category, includeChildren = true) => {
    const rowCategories = budgetTab === "income"
      ? incomeCategories
      : budgetTab === "investment" ? investmentCategories : expenseCategories;
    const rowCategoryIds = new Set(rowCategories.map((item) => item.id));
    const children = includeChildren
      ? categories.filter((item) => item.parent_id === category.id && rowCategoryIds.has(item.id))
      : [];
    return [
      ...children.map((item) => item.id),
      ...(rowCategoryIds.has(category.id) ? [category.id] : []),
    ];
  };
  const getRowMonthlyActual = (category: Category, month: number, kind: "income" | "expense") => {
    const ids = new Set(getRowCategoryIds(category).map((id) => categories.find((item) => item.id === id)?.name));
    return budgetYearTransactions
      .filter((transaction) => transaction.kind === kind && new Date(transaction.date).getMonth() === month && ids.has(transaction.category))
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  };
  const expenseTransactions = budgetYearTransactions.filter((transaction) =>
    transaction.kind === "expense");
  const incomeTransactions = budgetYearTransactions.filter((transaction) => transaction.kind === "income");
  const incomeLeafCategories = incomeCategories.filter((category) =>
    !incomeCategories.some((child) => child.parent_id === category.id));
  const excludedIncomeCategoryNames = new Set(incomeLeafCategories
    .filter((category) => !getBudgetPlan(category.id).includeInIncomeTotal)
    .map((category) => category.name));
  const calculatedIncomeTransactions = incomeTransactions.filter((transaction) =>
    !excludedIncomeCategoryNames.has(transaction.category));
  const investmentTransactions = budgetYearTransactions.filter((transaction) =>
    transaction.kind === "expense" && investmentCategories.some((category) => category.name === transaction.category));
  const monthlyBudgetSummary = budgetMonthLabels.map((label, month) => {
    const income = calculatedIncomeTransactions
      .filter((transaction) => new Date(transaction.date).getMonth() === month)
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const expense = expenseTransactions
      .filter((transaction) => new Date(transaction.date).getMonth() === month)
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    return { label, income, expense, difference: income - expense };
  });
  let runningBudgetBalance = 0;
  const monthlyBudgetSummaryWithBalance = monthlyBudgetSummary.map((month) => {
    runningBudgetBalance += month.difference;
    return { ...month, balance: runningBudgetBalance };
  });
  const budgetIncomeActual = calculatedIncomeTransactions.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  const budgetExpenseActual = expenseTransactions.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  const budgetInvestmentActual = investmentTransactions.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  const budgetIncomePlan = incomeCategories
    .filter((category) => !incomeCategories.some((child) => child.parent_id === category.id) && getBudgetPlan(category.id).includeInIncomeTotal)
    .reduce((sum, category) => sum + getBudgetPlan(category.id).monthly * 12, 0);
  const expenseLeafCategories = expenseCategories.filter((category) =>
    !expenseCategories.some((child) => child.parent_id === category.id));
  const mandatoryExpenseActual = expenseLeafCategories
    .filter((category) => getBudgetPlan(category.id).mandatory)
    .reduce((sum, category) => sum + budgetYearTransactions
      .filter((transaction) => transaction.kind === "expense" && transaction.category === category.name)
      .reduce((total, transaction) => total + Math.abs(transaction.amount), 0), 0);
  const mandatoryExpensePlan = expenseLeafCategories
    .filter((category) => getBudgetPlan(category.id).mandatory)
    .reduce((sum, category) => sum + getBudgetPlan(category.id).monthly * 12 + getBudgetPlan(category.id).reserveYear, 0);
  const expensePlan = expenseLeafCategories
    .reduce((sum, category) => sum + getBudgetPlan(category.id).monthly * 12 + getBudgetPlan(category.id).reserveYear, 0);
  const expenseShortTermMonthly = expenseLeafCategories
    .reduce((sum, category) => sum + getBudgetPlan(category.id).monthly, 0);
  const expenseShortTermYear = expenseShortTermMonthly * 12;
  const expenseMediumTermYear = expenseLeafCategories
    .reduce((sum, category) => sum + getBudgetPlan(category.id).reserveYear, 0);
  const expenseMediumTermMonthly = expenseMediumTermYear / 12;
  const expenseMonthlyPlan = expenseShortTermMonthly + expenseMediumTermMonthly;
  const plannedMonthlyBalance = budgetIncomePlan / 12 - expenseMonthlyPlan;
  const activeMonthCount = (items: Transaction[]) => Math.max(1, new Set(
    items.map((transaction) => new Date(transaction.date).getMonth()),
  ).size);
  const budgetCurrentMonthIndex = budgetYear === today.getFullYear() ? today.getMonth() : -1;
  const optionalExpenseActual = Math.max(0, budgetExpenseActual - mandatoryExpenseActual);
  const optionalExpensePlan = Math.max(0, expensePlan - mandatoryExpensePlan);
  const analyticsMonthNames = budgetMonthLabels.map((_, month) =>
    new Date(2000, month, 1).toLocaleDateString("ru-RU", { month: "long" }),
  );
  const analyticsTransactions = transactions.filter((transaction) =>
    new Date(transaction.date).getFullYear() === analyticsYear
  );
  const liquidCapital = accounts
    .filter((account) => !account.archived && account.include_in_total && account.is_liquid)
    .reduce((sum, account) => sum + account.balance, 0);
  const investmentCapital = brokerPortfolio?.total_value_rub
    ?? assets.reduce((sum, asset) => sum + asset.quantity * asset.current_price, 0);
  const debtCapital = accounts
    .filter((account) => !account.archived && account.include_in_total)
    .reduce((sum, account) => {
      const negativeBalance = Math.min(0, account.balance);
      return sum + Math.max(0, account.credit_amount || 0) - negativeBalance;
    }, 0);
  const currentNetCapital = liquidCapital + investmentCapital - debtCapital;
  const excludedIncomeCategoryNamesForYear = (year: number) => new Set(incomeLeafCategories
    .filter((category) => budgetPlans[String(year)]?.[String(category.id)]?.includeInIncomeTotal === false)
    .map((category) => category.name));
  const incomeSourceCategories = incomeCategories.filter((category) =>
    !categories.some((child) => child.parent_id === category.id)
  );
  const expenseRootCategories = sortedCategories.filter((category) =>
    !category.parent_id
    && effectiveCategoryKind(category) !== "income"
    && !investmentCategoryIds.has(category.id)
  );
  const selectedExpenseParent = selectedExpenseParentId
    ? expenseRootCategories.find((category) => category.id === selectedExpenseParentId) || expenseRootCategories[0]
    : expenseRootCategories[0];
  const expenseCategoryTreeFor = (category: Category): Category[] => {
    const descendants: Category[] = [];
    const pending = [category];
    while (pending.length) {
      const current = pending.pop();
      if (!current) continue;
      descendants.push(current);
      pending.push(...categories.filter((item) => item.parent_id === current.id));
    }
    return descendants;
  };
  const expenseCategoryNamesFor = (category: Category) =>
    new Set(expenseCategoryTreeFor(category).map((item) => item.name));
  const analyticsReferenceYear = analyticsPeriodMonth === "all"
    ? analyticsYear - 1
    : analyticsPeriodMonth === 0 ? analyticsYear - 1 : analyticsYear;
  const analyticsReferenceMonth = analyticsPeriodMonth === "all"
    ? "all"
    : (analyticsPeriodMonth + 11) % 12;
  const analyticsReferenceTransactions = transactions.filter((transaction) => {
    const date = new Date(transaction.date);
    return date.getFullYear() === analyticsReferenceYear
      && (analyticsReferenceMonth === "all" || date.getMonth() === analyticsReferenceMonth);
  });
  const analyticsPeriodTransactions = analyticsTransactions.filter((transaction) =>
    analyticsPeriodMonth === "all" || new Date(transaction.date).getMonth() === analyticsPeriodMonth
  );
  const isInvestmentTransaction = (transaction: Transaction) =>
    transaction.kind === "expense" && investmentCategoryIds.has(
      categories.find((category) => category.name === transaction.category)?.id || -1,
    );
  const isIncludedIncome = (transaction: Transaction, year: number) =>
    transaction.kind === "income" && !excludedIncomeCategoryNamesForYear(year).has(transaction.category);
  const isMandatoryCategoryName = (categoryName: string, year: number) => {
    let category = categories.find((item) => item.name === categoryName);
    while (category) {
      if (budgetPlans[String(year)]?.[String(category.id)]?.mandatory) return true;
      category = category.parent_id === null
        ? undefined
        : categories.find((item) => item.id === category?.parent_id);
    }
    return false;
  };
  const analyticsPeriodStepCount = analyticsPeriodMonth === "all"
    ? 12
    : new Date(analyticsYear, analyticsPeriodMonth + 1, 0).getDate();
  const analyticsPreviousStepCount = analyticsReferenceMonth === "all"
    ? 12
    : new Date(analyticsReferenceYear, Number(analyticsReferenceMonth) + 1, 0).getDate();
  const analyticsBucketTransactions = (source: Transaction[], year: number, month: number | "all", index: number) =>
    source.filter((transaction) => {
      const date = new Date(transaction.date);
      return date.getFullYear() === year
        && (month === "all" ? date.getMonth() === index : date.getMonth() === month && date.getDate() === index + 1);
    });
  const analyticsTimeline = Array.from({ length: analyticsPeriodStepCount }, (_, index) => {
    const month = analyticsPeriodMonth === "all" ? index : analyticsPeriodMonth;
    const day = analyticsPeriodMonth === "all" ? 1 : index + 1;
    const date = new Date(analyticsYear, month, day);
    const startDate = dateKey(date);
    const endDate = analyticsPeriodMonth === "all"
      ? dateKey(new Date(analyticsYear, month + 1, 0))
      : startDate;
    const currentBucket = analyticsBucketTransactions(analyticsPeriodTransactions, analyticsYear, analyticsPeriodMonth, index);
    const previousBucket = index < analyticsPreviousStepCount
      ? analyticsBucketTransactions(analyticsReferenceTransactions, analyticsReferenceYear, analyticsReferenceMonth, index)
      : [];
    const sum = (items: Transaction[], predicate: (transaction: Transaction) => boolean) =>
      items.filter(predicate).reduce((total, transaction) => total + Math.abs(transaction.amount), 0);
    const currentExpenses = currentBucket.filter((transaction) => transaction.kind === "expense" && !isInvestmentTransaction(transaction));
    const previousExpenses = previousBucket.filter((transaction) => transaction.kind === "expense" && !isInvestmentTransaction(transaction));
    const mandatory = (items: Transaction[], year: number) => items
      .filter((transaction) => transaction.kind === "expense" && !isInvestmentTransaction(transaction))
      .reduce((total, transaction) => total + (isMandatoryCategoryName(transaction.category, year) ? Math.abs(transaction.amount) : 0), 0);
    const label = analyticsPeriodMonth === "all" ? budgetMonthLabels[index] : String(day);
    return {
      index,
      label,
      startDate,
      endDate,
      income: sum(currentBucket, (transaction) => isIncludedIncome(transaction, analyticsYear)),
      expense: currentExpenses.reduce((total, transaction) => total + Math.abs(transaction.amount), 0),
      investment: sum(currentBucket, isInvestmentTransaction),
      mandatory: mandatory(currentBucket, analyticsYear),
      optional: currentExpenses.reduce((total, transaction) => total + (isMandatoryCategoryName(transaction.category, analyticsYear) ? 0 : Math.abs(transaction.amount)), 0),
      previousIncome: sum(previousBucket, (transaction) => isIncludedIncome(transaction, analyticsReferenceYear)),
      previousExpense: previousExpenses.reduce((total, transaction) => total + Math.abs(transaction.amount), 0),
      previousInvestment: sum(previousBucket, isInvestmentTransaction),
      previousMandatory: mandatory(previousBucket, analyticsReferenceYear),
      previousOptional: previousExpenses.reduce((total, transaction) => total + (isMandatoryCategoryName(transaction.category, analyticsReferenceYear) ? 0 : Math.abs(transaction.amount)), 0),
      expenseTransactions: currentExpenses,
    };
  });
  const analyticsExpenseTransactions = analyticsPeriodTransactions.filter((transaction) =>
    transaction.kind === "expense" && !isInvestmentTransaction(transaction)
  );
  const analyticsPeriodIncome = analyticsPeriodTransactions
    .filter((transaction) => isIncludedIncome(transaction, analyticsYear))
    .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  const analyticsPeriodExpense = analyticsExpenseTransactions
    .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  const analyticsSavingsRate = analyticsPeriodIncome
    ? (analyticsPeriodIncome - analyticsPeriodExpense) / analyticsPeriodIncome * 100
    : null;
  const analyticsActiveOperationSteps = new Set(analyticsPeriodTransactions
    .filter((transaction) => transaction.kind !== "transfer")
    .map((transaction) => new Date(transaction.date).getMonth())).size;
  const analyticsAverageStepCount = analyticsPeriodMonth === "all"
    ? Math.max(1, analyticsActiveOperationSteps)
    : analyticsPeriodStepCount;
  const analyticsAverageExpense = analyticsPeriodExpense / (analyticsPeriodMonth === "all"
    ? analyticsAverageStepCount
    : analyticsPeriodStepCount);
  const expenseParentRows = expenseRootCategories.map((category) => {
    const names = expenseCategoryNamesFor(category);
    const value = analyticsExpenseTransactions
      .filter((transaction) => names.has(transaction.category))
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const previousValue = analyticsReferenceTransactions
      .filter((transaction) => transaction.kind === "expense" && !isInvestmentTransaction(transaction) && names.has(transaction.category))
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    return { id: category.id, name: category.name, value, previousValue, color: category.color, categoryNames: [...names] };
  }).filter((item) => item.value > 0 || analyticsCompare && item.previousValue > 0);
  const expenseParentTotal = expenseParentRows.reduce((sum, item) => sum + item.value, 0);
  const expenseParentPreviousTotal = expenseParentRows.reduce((sum, item) => sum + item.previousValue, 0);
  const expenseSubcategoryRows = selectedExpenseParent
    ? expenseCategoryTreeFor(selectedExpenseParent)
      .map((category) => {
        const value = analyticsExpenseTransactions
          .filter((transaction) => transaction.category === category.name)
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
        const previousValue = analyticsReferenceTransactions
          .filter((transaction) => transaction.kind === "expense" && !isInvestmentTransaction(transaction) && transaction.category === category.name)
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
        return { id: category.id, name: category.name, value, previousValue, color: category.color };
      })
      .filter((item) => item.value > 0 || analyticsCompare && item.previousValue > 0)
    : [];
  const expenseSubcategoryTotal = expenseSubcategoryRows.reduce((sum, item) => sum + item.value, 0);
  const selectedAnalyticsTrendCategory = categories.find((category) => category.id === analyticsTrendCategoryId
    && selectedExpenseParent
    && expenseCategoryTreeFor(selectedExpenseParent).some((item) => item.id === category.id))
    || selectedExpenseParent
    || null;
  const analyticsTrendTimeline = analyticsTimeline.map((step) => {
    const currentBucket = analyticsBucketTransactions(analyticsPeriodTransactions, analyticsYear, analyticsPeriodMonth, step.index);
    const previousBucket = step.index < analyticsPreviousStepCount
      ? analyticsBucketTransactions(analyticsReferenceTransactions, analyticsReferenceYear, analyticsReferenceMonth, step.index)
      : [];
    return {
      ...step,
      value: selectedAnalyticsTrendCategory
        ? currentBucket.filter((transaction) => transaction.kind === "expense" && transaction.category === selectedAnalyticsTrendCategory.name)
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0)
        : 0,
      previousValue: selectedAnalyticsTrendCategory
        ? previousBucket.filter((transaction) => transaction.kind === "expense" && transaction.category === selectedAnalyticsTrendCategory.name)
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0)
        : 0,
    };
  });
  const analyticsTrendTotal = analyticsTrendTimeline.reduce((sum, step) => sum + step.value, 0);
  const analyticsTrendPreviousTotal = selectedAnalyticsTrendCategory
    ? analyticsReferenceTransactions
      .filter((transaction) => transaction.kind === "expense" && transaction.category === selectedAnalyticsTrendCategory.name)
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0)
    : 0;
  const analyticsTrendAverage = analyticsTrendTotal / analyticsAverageStepCount;
  const selectedIncomeSourceCategoryName = incomeSourceCategoryId === "all"
    ? null
    : incomeSourceCategories.find((category) => category.id === incomeSourceCategoryId)?.name || null;
  const incomeSourceTimeline = analyticsTimeline.map((step) => {
    const currentBucket = analyticsBucketTransactions(analyticsPeriodTransactions, analyticsYear, analyticsPeriodMonth, step.index);
    const previousBucket = step.index < analyticsPreviousStepCount
      ? analyticsBucketTransactions(analyticsReferenceTransactions, analyticsReferenceYear, analyticsReferenceMonth, step.index)
      : [];
    const isSourceIncome = (transaction: Transaction, year: number) =>
      isIncludedIncome(transaction, year)
      && (!selectedIncomeSourceCategoryName || transaction.category === selectedIncomeSourceCategoryName);
    return {
      ...step,
      value: currentBucket.filter((transaction) => isSourceIncome(transaction, analyticsYear))
        .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0),
      previousValue: previousBucket.filter((transaction) => isSourceIncome(transaction, analyticsReferenceYear))
        .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0),
    };
  });
  const incomeSourceTotal = incomeSourceTimeline.reduce((sum, item) => sum + item.value, 0);
  const incomeSourcePreviousTotal = analyticsReferenceTransactions
    .filter((transaction) => isIncludedIncome(transaction, analyticsReferenceYear)
      && (!selectedIncomeSourceCategoryName || transaction.category === selectedIncomeSourceCategoryName))
    .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
  const incomeSourceAverage = incomeSourceTotal / analyticsAverageStepCount;
  const analyticsPeakExpense = analyticsTimeline.reduce<(typeof analyticsTimeline)[number] | null>(
    (peak, step) => step.expense > (peak?.expense || 0) ? step : peak,
    null,
  );
  const selectedYearExpenseTransactions = analyticsTransactions.filter((transaction) =>
    transaction.kind === "expense" && !isInvestmentTransaction(transaction)
  );
  const selectedYearActiveMonths = new Set(selectedYearExpenseTransactions
    .map((transaction) => new Date(transaction.date).getMonth())).size;
  const averageMonthlyExpenses = selectedYearExpenseTransactions
    .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0) / Math.max(1, selectedYearActiveMonths);
  const fireTarget = averageMonthlyExpenses * 300;
  const firePercent = fireTarget > 0 ? currentNetCapital / fireTarget * 100 : null;
  const todayKey = dateKey(today);
  const getCapitalAtDate = (targetDate: string) => {
    if (targetDate > todayKey) return null;
    const laterTransactions = transactions.filter((transaction) => {
      const key = dateKey(new Date(transaction.date));
      return key > targetDate && key <= todayKey && transaction.kind !== "transfer";
    });
    const laterCashFlow = laterTransactions.reduce((sum, transaction) =>
      sum + (transaction.kind === "income" ? Math.abs(transaction.amount) : -Math.abs(transaction.amount)), 0);
    return currentNetCapital - laterCashFlow;
  };
  const analyticsCapitalHistory = analyticsTimeline.map((step, index) => {
    const previousMonth = analyticsReferenceMonth === "all" ? index : Number(analyticsReferenceMonth);
    const previousDay = analyticsReferenceMonth === "all" ? 1 : index + 1;
    const previousDate = new Date(analyticsReferenceYear, previousMonth, previousDay);
    const netCapital = getCapitalAtDate(step.endDate);
    return {
      ...step,
      netCapital,
      previousNetCapital: index < analyticsPreviousStepCount ? getCapitalAtDate(dateKey(previousDate)) : 0,
      fireProgress: netCapital === null || fireTarget <= 0 ? null : netCapital / fireTarget * 100,
    };
  });
  const analyticsOperationTransactions = analyticsOperationFilter
    ? transactions.filter((transaction) => {
      const key = dateKey(new Date(transaction.date));
      return transaction.kind === "expense"
        && key >= analyticsOperationFilter.startDate
        && key <= analyticsOperationFilter.endDate
        && (!analyticsOperationFilter.categoryNames || analyticsOperationFilter.categoryNames.includes(transaction.category))
        && (!analyticsOperationFilter.expenseClass
          || isMandatoryCategoryName(transaction.category, new Date(transaction.date).getFullYear())
            === (analyticsOperationFilter.expenseClass === "mandatory"));
    }).sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
    : [];
  const openAnalyticsOperations = (filter: {
    label: string;
    startDate: string;
    endDate: string;
    categoryNames?: string[];
    expenseClass?: "mandatory" | "optional";
  }) => setAnalyticsOperationFilter(filter);
  const visibleExpenseBudgetRows = expenseBudgetRows.filter(({ category, hasChildren }) => {
    if (budgetExpenseFilter === "all") return true;
    const rowIds = getRowCategoryIds(category);
    const planIds = hasChildren ? rowIds.filter((id) => id !== category.id) : [category.id];
    if (budgetExpenseFilter === "mandatory") {
      return planIds.some((id) => getBudgetPlan(id).mandatory);
    }
    const categoryNames = new Set(rowIds.map((id) => categories.find((item) => item.id === id)?.name));
    const actual = expenseTransactions
      .filter((transaction) => categoryNames.has(transaction.category))
      .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
    const plan = planIds.reduce((sum, id) => {
      const categoryPlan = getBudgetPlan(id);
      return sum + categoryPlan.monthly * 12 + categoryPlan.reserveYear;
    }, 0);
    return actual > plan || hasChildren && planIds.some((id) => {
      const child = categories.find((item) => item.id === id);
      if (!child) return false;
      const childPlan = getBudgetPlan(id);
      const childActual = expenseTransactions
        .filter((transaction) => transaction.category === child.name)
        .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
      return childActual > childPlan.monthly * 12 + childPlan.reserveYear;
    });
  });
  const selectedBudgetCategory = selectedBudgetCell
    ? categories.find((category) => category.id === selectedBudgetCell.categoryId) || null
    : null;
  const selectedBudgetCategoryNames = selectedBudgetCategory
    ? new Set(getRowCategoryIds(selectedBudgetCategory).map((id) => categories.find((category) => category.id === id)?.name))
    : new Set<string | undefined>();
  const selectedBudgetTransactions = selectedBudgetCell
    ? budgetYearTransactions
      .filter((transaction) => new Date(transaction.date).getMonth() === selectedBudgetCell.month
        && selectedBudgetCategoryNames.has(transaction.category)
        && (budgetTab === "income" ? transaction.kind === "income" : transaction.kind === "expense"))
      .sort((left, right) => new Date(right.date).getTime() - new Date(left.date).getTime())
    : [];
  const updateBudgetPlan = (categoryId: number, field: "monthly" | "reserveYear", value: number) => {
    setBudgetPlans((current) => {
      const yearKey = String(budgetYear);
      const categoryKey = String(categoryId);
      const existing = current[yearKey]?.[categoryKey] || { monthly: 0, reserveYear: 0, mandatory: false, includeInIncomeTotal: true };
      return {
        ...current,
        [yearKey]: {
          ...current[yearKey],
          [categoryKey]: { ...existing, [field]: value },
        },
      };
    });
    setBudgetError("");
    setBudgetStatus("");
  };
  const toggleBudgetMandatory = (categoryId: number) => {
    setBudgetPlans((current) => {
      const yearKey = String(budgetYear);
      const categoryKey = String(categoryId);
      const existing = current[yearKey]?.[categoryKey] || { monthly: 0, reserveYear: 0, mandatory: false, includeInIncomeTotal: true };
      return {
        ...current,
        [yearKey]: {
          ...current[yearKey],
          [categoryKey]: { ...existing, mandatory: !existing.mandatory },
        },
      };
    });
    setBudgetError("");
    setBudgetStatus("");
  };
  const toggleIncomeCalculation = (categoryId: number) => {
    setBudgetPlans((current) => {
      const yearKey = String(budgetYear);
      const categoryKey = String(categoryId);
      const existing = current[yearKey]?.[categoryKey] || { monthly: 0, reserveYear: 0, mandatory: false, includeInIncomeTotal: true };
      return {
        ...current,
        [yearKey]: {
          ...current[yearKey],
          [categoryKey]: { ...existing, includeInIncomeTotal: !existing.includeInIncomeTotal },
        },
      };
    });
    setBudgetError("");
    setBudgetStatus("");
  };
  const fillBudgetPlanFromActual = () => {
    if (expenseLeafCategories.length === 0) {
      setBudgetError("Нет категорий расходов, для которых можно заполнить план");
      setBudgetStatus("");
      return;
    }
    const trackedMonths = new Set(expenseTransactions.map((transaction) => new Date(transaction.date).getMonth()));
    if (trackedMonths.size === 0) {
      setBudgetError("За этот год пока нет расходов, по которым можно заполнить план");
      setBudgetStatus("");
      return;
    }
    setFillBudgetPlanConfirmOpen(true);
  };
  const confirmFillBudgetPlanFromActual = () => {
    const trackedMonths = new Set(expenseTransactions.map((transaction) => new Date(transaction.date).getMonth()));
    if (trackedMonths.size === 0) {
      setFillBudgetPlanConfirmOpen(false);
      setBudgetError("За этот год пока нет расходов, по которым можно заполнить план");
      setBudgetStatus("");
      return;
    }
    const divisor = trackedMonths.size;
    setBudgetPlans((current) => {
      const yearKey = String(budgetYear);
      const yearPlans = { ...current[yearKey] };
      expenseLeafCategories.forEach((category) => {
        const categoryActual = expenseTransactions
          .filter((transaction) => transaction.category === category.name)
          .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
        const categoryKey = String(category.id);
        const existing = yearPlans[categoryKey] || {
          monthly: 0,
          reserveYear: 0,
          mandatory: false,
          includeInIncomeTotal: true,
        };
        yearPlans[categoryKey] = { ...existing, monthly: categoryActual / divisor };
      });
      return { ...current, [yearKey]: yearPlans };
    });
    setFillBudgetPlanConfirmOpen(false);
    setBudgetError("");
    setBudgetStatus(`Краткосрочный план рассчитан по факту за ${trackedMonths.size} активн. мес.`);
  };
  const copyPreviousBudgetPlan = () => {
    const previousYearPlan = budgetPlans[String(budgetYear - 1)];
    if (!previousYearPlan || Object.keys(previousYearPlan).length === 0) {
      setBudgetError(`Нет сохранённого плана за ${budgetYear - 1} год`);
      return;
    }
    setBudgetPlans((current) => ({ ...current, [String(budgetYear)]: { ...previousYearPlan } }));
    setBudgetError("");
    setBudgetStatus("");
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
          <NavItem icon={<Target size={18} />} label="Цели" active={activeNav === "Цели"} onClick={() => setActiveNav("Цели")} />
          <NavItem icon={<BarChart3 size={18} />} label="Аналитика" active={activeNav === "Аналитика"} onClick={() => setActiveNav("Аналитика")} />
          <NavItem icon={<TrendingUp size={18} />} label="Инвестиции" active={activeNav === "Инвестиции"} onClick={() => { setInvestmentPage("portfolio"); setActiveNav("Инвестиции"); }} />
        </nav>
        <div className="mt-auto space-y-1">
          <NavItem icon={<Settings size={18} />} label="Настройки" active={activeNav === "Настройки"} onClick={() => setActiveNav("Настройки")} />
          <div className="mt-4 border-t border-zinc-200 px-2 pt-4 text-xs text-zinc-500 dark:border-white/[0.07]">
            Личный аккаунт
          </div>
        </div>
      </aside>

      <main className="md:ml-[248px]">
        <header className="sticky top-0 z-20 flex min-h-[72px] flex-wrap items-center justify-between gap-3 border-b border-[#eaecf0] bg-white/90 px-4 py-3 backdrop-blur-xl md:px-7 dark:border-white/[0.07] dark:bg-[#09090b]/85">
          <div className="text-sm font-medium">{titleMap[activeNav]}</div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div role="group" aria-label="Валюта отображения" className="flex h-9 items-center rounded-lg border border-zinc-200 p-0.5 text-xs dark:border-white/[0.08]">
              <button type="button" onClick={() => setDisplayCurrency("RUB")} aria-pressed={displayCurrency === "RUB"} aria-label="Показывать суммы в рублях" className={`h-8 rounded-md px-2 ${displayCurrency === "RUB" ? "bg-[#10a37f]/10 font-semibold text-[#10a37f]" : "text-zinc-500"}`}>₽</button>
              <span className="group relative">
                <button
                  type="button"
                  onClick={() => setDisplayCurrency("USD")}
                  disabled={usdRate === null}
                  aria-pressed={displayCurrency === "USD"}
                  aria-label="Показывать суммы в долларах США"
                  aria-describedby="usd-rate-tooltip"
                  className={`h-8 rounded-md px-2 disabled:cursor-not-allowed disabled:opacity-40 ${displayCurrency === "USD" ? "bg-[#10a37f]/10 font-semibold text-[#10a37f]" : "text-zinc-500"}`}
                >$</button>
                <span
                  id="usd-rate-tooltip"
                  role="tooltip"
                  className="pointer-events-none invisible absolute right-0 top-full z-50 mt-2 w-64 max-w-[calc(100vw-2rem)] translate-y-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left text-xs leading-5 text-zinc-700 opacity-0 shadow-xl transition-all duration-150 group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100 dark:border-white/[0.1] dark:bg-[#18181b] dark:text-zinc-200"
                >
                  {usdRateError || (usdRate !== null && usdRateDate
                    ? `Курс ЦБ РФ на ${usdRateDate}: 1 USD = ${formatMoney(usdRate)}`
                    : usdRate !== null
                      ? `Курс ЦБ РФ: 1 USD = ${formatMoney(usdRate)}`
                      : "Загрузка курса ЦБ РФ")}
                </span>
              </span>
            </div>
            {displayCurrency === "USD" && usdRate !== null && <span className="hidden text-[10px] text-zinc-500 lg:inline">ЦБ: {formatMoney(usdRate)} / $</span>}
            {usdRateError && <span role="status" className="max-w-40 text-[10px] text-rose-500">Курс ЦБ недоступен</span>}
            <button
              onClick={() => {
                const next = !privacyMode;
                financialAmountsHidden = next;
                setPrivacyMode(next);
              }}
              className="grid h-9 w-9 place-items-center rounded-lg border border-zinc-200 bg-white text-zinc-500 dark:border-white/[0.08] dark:bg-white/[0.04]"
              aria-label={privacyMode ? "Показать суммы" : "Скрыть суммы"}
              aria-pressed={privacyMode}
              title={privacyMode ? "Показать суммы" : "Скрыть суммы"}
            >
              {privacyMode ? <EyeOff size={17} /> : <Eye size={17} />}
            </button>
            <button onClick={() => setDark((value) => !value)} className="grid h-9 w-9 place-items-center rounded-lg border border-zinc-200 bg-white text-zinc-500 dark:border-white/[0.08] dark:bg-white/[0.04]" aria-label="Сменить тему">
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
          </div>
        </header>

        <div className="mx-auto max-w-[1500px] space-y-5 p-4 md:p-7">
          {(appDataError || appDataWarning) && (
            <div role="alert" className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-rose-500/20 bg-rose-500/[0.06] px-3 py-2 text-sm text-rose-500">
              <span className="min-w-0 flex-1">{[appDataError, appDataWarning].filter(Boolean).join(". ")}</span>
              <div className="flex shrink-0 flex-wrap gap-2">
                {appDataWarning && appDataConflicts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAppDataConflictError("");
                      setAppDataConflictModalOpen(true);
                    }}
                    className="rounded px-2 py-1 text-xs font-medium hover:bg-rose-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500"
                  >
                    Оставить SQLite и удалить копию
                  </button>
                )}
                {appDataWarning && (
                  <button
                    type="button"
                    onClick={() => setAppDataWarning("")}
                    className="rounded px-2 py-1 text-xs font-medium hover:bg-rose-500/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-500"
                    aria-label="Скрыть предупреждение о старых настройках"
                  >
                    Скрыть
                  </button>
                )}
              </div>
            </div>
          )}
          {activeNav === "Счета" && (
            <section className="space-y-5">
              <div>
                <h1 className="text-2xl font-semibold">Счета</h1>
                <p className="mt-1 text-sm text-zinc-500">Ваши карты, накопления и вклады · перетащите карточку, чтобы изменить порядок</p>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <Card><p className="text-xs text-zinc-500">Всего активов</p><p className="mt-2 text-xl font-semibold text-zinc-900 dark:text-white">{formatMoney(accountTotals.assets)}</p></Card>
                <Card><p className="text-xs text-zinc-500">Всего долгов</p><p className="mt-2 text-xl font-semibold text-rose-500">{formatMoney(accountTotals.debts)}</p></Card>
                <Card><p className="text-xs text-zinc-500">Итоговый баланс</p><p className={`mt-2 text-xl font-semibold ${accountTotals.net < 0 ? "text-rose-500" : "text-emerald-500"}`}>{formatMoney(accountTotals.net)}</p></Card>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-sm text-zinc-500">Отображение счетов</span>
                <div className="flex h-9 items-center rounded-lg border border-zinc-200 p-0.5 text-xs dark:border-white/[0.08]">
                  <button type="button" onClick={() => setAccountDisplayMode("grid")} aria-pressed={accountDisplayMode === "grid"} className={`h-8 rounded-md px-3 ${accountDisplayMode === "grid" ? "bg-violet-500/10 font-semibold text-violet-600" : "text-zinc-500"}`}>Сетка и сортировка</button>
                  <button type="button" onClick={() => setAccountDisplayMode("grouped")} aria-pressed={accountDisplayMode === "grouped"} className={`h-8 rounded-md px-3 ${accountDisplayMode === "grouped" ? "bg-violet-500/10 font-semibold text-violet-600" : "text-zinc-500"}`}>По категориям</button>
                </div>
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
                  {accountDisplayMode === "grid" && <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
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
                        <div className="mt-auto flex h-16 flex-col justify-end">
                          <span className={`text-lg font-semibold ${account.balance < 0 ? "text-rose-500" : "text-zinc-900 dark:text-white"}`}>{formatMoney(account.balance, account.currency)}</span>
                          {account.interest_rate !== null && account.interest_rate > 0 && isSavingsAccount(account.account_type) ? (
                            <span className="mt-2 h-4 max-w-full truncate rounded-full bg-emerald-500/10 px-2 text-[10px] font-medium leading-4 text-emerald-600 dark:text-emerald-400" title={`${account.interest_rate}% · ~${formatMoney(account.balance * account.interest_rate / 1200, account.currency)}/мес.`}>
                              {account.interest_rate}% · ~{formatMoney(account.balance * account.interest_rate / 1200, account.currency)}/мес.
                            </span>
                          ) : isCreditAccount(account.account_type) && creditRepaymentLabel(account) ? (
                            <span className="mt-2 h-4 max-w-full truncate rounded-full bg-emerald-500/10 px-2 text-[10px] font-medium leading-4 text-emerald-600 dark:text-emerald-400" title={creditRepaymentLabel(account) || undefined}>
                              {creditRepaymentLabel(account)}
                            </span>
                          ) : <span aria-hidden="true" className="mt-2 h-4" />}
                        </div>
                        <span className="mt-2 text-[10px] text-zinc-500">
                          {accountLastActivity.has(account.id) ? `Обновлено ${formatShortDate(accountLastActivity.get(account.id)!)}` : "Операций пока нет"}
                        </span>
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
                  }
                  {accountDisplayMode === "grouped" && <div className="space-y-5">
                    {accountGroups.map(([groupName, groupAccounts], index) => {
                      const isExpanded = !collapsedAccountGroups.includes(groupName);
                      const subtotal = groupAccounts
                        .filter((account) => account.include_in_total)
                        .reduce((sum, account) => sum + account.balance, 0);
                      return (
                      <section key={groupName} className="rounded-2xl border border-zinc-200 bg-white p-4 dark:border-white/[0.08] dark:bg-[#111114]">
                        <button
                          type="button"
                          aria-expanded={isExpanded}
                          aria-controls={`account-group-${index}`}
                          onClick={() => setCollapsedAccountGroups((current) =>
                            isExpanded ? [...current, groupName] : current.filter((name) => name !== groupName))}
                          className="mb-3 flex w-full items-center justify-between gap-3 text-left"
                        >
                          <span className="flex items-center gap-2">
                            <ChevronDown size={16} className={`text-zinc-500 transition-transform ${isExpanded ? "" : "-rotate-90"}`} />
                            <span className="text-sm font-semibold">{groupName}</span>
                          </span>
                          <span className="text-sm font-semibold">{formatMoney(subtotal)}</span>
                        </button>
                        <div id={`account-group-${index}`} className={`${isExpanded ? "grid" : "hidden"} grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4`}>
                          {groupAccounts.map((account) => (
                            <button key={account.id} type="button" onClick={() => setSelectedAccount(account)} className="flex min-h-36 flex-col rounded-xl border border-zinc-200 p-4 text-left transition hover:border-violet-400 dark:border-white/[0.08]" style={{ borderTopColor: account.color, borderTopWidth: 3 }}>
                              <span className="w-full truncate text-sm font-semibold">{account.name}</span>
                              <span className="mt-1 w-full truncate text-xs text-zinc-500">{account.bank || "Банк не указан"} · {account.account_type}</span>
                              <div className="mt-auto flex h-16 flex-col justify-end">
                                <span className={`text-lg font-semibold ${account.balance < 0 ? "text-rose-500" : "text-zinc-900 dark:text-white"}`}>{formatMoney(account.balance, account.currency)}</span>
                                {account.interest_rate !== null && account.interest_rate > 0 && isSavingsAccount(account.account_type) ? (
                                  <span className="mt-2 h-4 max-w-full truncate rounded-full bg-emerald-500/10 px-2 text-[10px] font-medium leading-4 text-emerald-600 dark:text-emerald-400" title={`${account.interest_rate}% · ~${formatMoney(account.balance * account.interest_rate / 1200, account.currency)}/мес.`}>
                                    {account.interest_rate}% · ~{formatMoney(account.balance * account.interest_rate / 1200, account.currency)}/мес.
                                  </span>
                                ) : isCreditAccount(account.account_type) && creditRepaymentLabel(account) ? (
                                  <span className="mt-2 h-4 max-w-full truncate rounded-full bg-emerald-500/10 px-2 text-[10px] font-medium leading-4 text-emerald-600 dark:text-emerald-400" title={creditRepaymentLabel(account) || undefined}>
                                    {creditRepaymentLabel(account)}
                                  </span>
                                ) : <span aria-hidden="true" className="mt-2 h-4" />}
                              </div>
                              <span className="mt-2 text-[10px] text-zinc-500">
                                {accountLastActivity.has(account.id) ? `Обновлено ${formatShortDate(accountLastActivity.get(account.id)!)}` : "Операций пока нет"}
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>
                    );})}
                  </div>}
                </>
              )}
              {archivedAccounts.length > 0 && (
                <details className="rounded-2xl border border-zinc-200 bg-white p-5 dark:border-white/[0.07] dark:bg-[#111114]">
                  <summary className="cursor-pointer text-sm font-semibold">Архивные счета ({archivedAccounts.length})</summary>
                  <div className="mt-3 divide-y divide-zinc-100 dark:divide-white/[0.06]">
                    {archivedAccounts.map((account) => (
                      <button key={account.id} onClick={() => setSelectedAccount(account)} className="flex w-full items-center justify-between py-3 text-sm text-left">
                        <span>{account.name}</span><span className={account.balance < 0 ? "text-rose-500" : "text-emerald-500"}>{formatMoney(account.balance, account.currency)}</span>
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
                      setCategoryKind("expense");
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
                      setTransactionCategoryInput("");
                      setTransactionTagsInput("");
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
                <Card><p className="text-xs text-zinc-500">Сальдо</p><p className={`mt-2 text-xl font-semibold ${operationKpi.net >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{visibleMoneySign(operationKpi.net > 0 ? "+" : "")}{formatMoney(operationKpi.net)}</p></Card>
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
                  <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все категории</option><option value="">Без категории</option>{operationCategoryOptions.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}</select>
                </div>
              </Card>

              {selectedTransactions.length > 0 && (
                <Card className="flex flex-wrap items-center justify-between gap-3">
                  <span className="text-sm">Выбрано операций: {selectedTransactions.length}</span>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => { setBulkCategoryInput(""); setBulkActionError(""); setBulkCategoryModalOpen(true); }} className="h-9 rounded-lg border border-zinc-200 px-3 text-xs dark:border-white/[0.08]">Сменить категорию</button>
                    <button type="button" onClick={() => { setBulkActionError(""); setBulkDeleteModalOpen(true); }} className="h-9 rounded-lg bg-rose-600 px-3 text-xs font-medium text-white">Удалить выбранные</button>
                    <button type="button" onClick={() => setSelectedTransactions([])} className="h-9 rounded-lg px-3 text-xs text-zinc-500">Снять выбор</button>
                  </div>
                  {bulkActionError && <p role="alert" className="w-full text-xs text-rose-500">{bulkActionError}</p>}
                </Card>
              )}

              {transactionsByDay.length === 0 ? (
                <Card><p className="py-8 text-center text-sm text-zinc-500">Операций за выбранный период нет</p></Card>
              ) : (
                <div className="space-y-4">
                  {transactionsByDay.map((group) => (
                    <Card key={group.key}>
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-zinc-100 px-3 py-2 text-sm dark:bg-white/[0.04]">
                        <span className="font-semibold">{group.label}</span>
                        <span className="text-xs text-zinc-500">Итог дня: <strong className={group.total >= 0 ? "text-emerald-500" : "text-rose-500"}>{visibleMoneySign(group.total > 0 ? "+" : "")}{formatMoney(group.total)}</strong></span>
                      </div>
                      <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                        {group.transactions.map((transaction) => {
                          const transactionCategory = transaction.kind === "income" || transaction.kind === "expense"
                            ? findCategoryForKind(transaction.category, transaction.kind)
                            : undefined;
                          const uncategorized = isUncategorizedTransaction(transaction);
                          return (
                            <div key={transaction.id} className={`group flex items-center gap-3 py-3 ${uncategorized ? "rounded-lg bg-zinc-500/[0.05] px-2" : ""}`}>
                            <input
                              type="checkbox"
                              aria-label={`Выбрать операцию ${transaction.title}`}
                              checked={selectedTransactions.includes(transaction.id)}
                              onChange={(event) => setSelectedTransactions((current) => event.target.checked
                                ? [...current, transaction.id]
                                : current.filter((id) => id !== transaction.id))}
                              className="accent-violet-600 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 checked:opacity-100"
                            />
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
                              {visibleMoneySign(transaction.kind === "income" ? "+" : transaction.kind === "expense" || transaction.kind === "transfer" && transaction.amount < 0 ? "−" : transaction.kind === "transfer" ? "+" : "")}{formatMoney(Math.abs(transaction.amount))}
                            </span>
                            <button onClick={() => { setTransactionDeleteError(""); setTransactionDeleteTarget(transaction); }} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-400 hover:bg-rose-500/10 hover:text-rose-500" aria-label="Удалить операцию"><Trash2 size={15} /></button>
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

          {activeNav === "Бюджет" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold">Бюджет</h1>
                  <p className="mt-1 text-sm text-zinc-500">Планирование и фактические операции за год</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex h-9 items-center rounded-lg border border-zinc-200 dark:border-white/[0.08]">
                    <button type="button" aria-label="Предыдущий год" onClick={() => setBudgetYear((year) => year - 1)} className="grid h-8 w-9 place-items-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white"><ChevronDown size={16} className="rotate-90" /></button>
                    <span className="min-w-12 text-center text-sm font-semibold">{budgetYear}</span>
                    <button type="button" aria-label="Следующий год" onClick={() => setBudgetYear((year) => year + 1)} className="grid h-8 w-9 place-items-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white"><ChevronDown size={16} className="-rotate-90" /></button>
                  </div>
                  <TooltipPopup text={`Заменить планы ${budgetYear} года сохранённым планом ${budgetYear - 1} года`} className="inline-flex" tabIndex={-1}>
                    <button type="button" onClick={copyPreviousBudgetPlan} disabled={!budgetPlansLoaded} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm font-medium transition hover:bg-zinc-50 disabled:opacity-50 dark:border-white/[0.08] dark:hover:bg-white/[0.05]">
                      <Archive size={15} /> Скопировать план с прошлого года
                    </button>
                  </TooltipPopup>
                </div>
              </div>

              {budgetError && <p role="alert" className="rounded-lg border border-rose-500/20 bg-rose-500/[0.06] px-3 py-2 text-sm text-rose-500">{budgetError}</p>}
              {budgetStatus && <p role="status" className="rounded-lg border border-emerald-500/20 bg-emerald-500/[0.05] px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400">{budgetStatus}</p>}

              <Card className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 p-4">
                <div>
                  <p className="text-xs text-zinc-500">Общий план расходов</p>
                  <p className="mt-1 text-sm font-semibold tabular-nums">{formatMoney(expenseMonthlyPlan)} / мес. <span className="font-normal text-zinc-500">· {formatMoney(expensePlan)} / год</span></p>
                </div>
                <div>
                  <p className="text-xs text-zinc-500">Плановое сальдо · доходы − расходы</p>
                  <p className={`mt-1 text-sm font-semibold tabular-nums ${plannedMonthlyBalance < 0 ? "text-rose-500" : "text-emerald-500"}`}>
                    {formatMoney(plannedMonthlyBalance)} / мес. <span className="font-normal text-zinc-500">· {formatMoney(budgetIncomePlan - expensePlan)} / год</span>
                  </p>
                </div>
              </Card>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Card className="p-4">
                  <p className="text-sm font-semibold">Доходы (год)</p>
                  <p className="mt-3 text-sm"><span className="font-semibold">Факт:</span> <span className={budgetIncomeActual > budgetIncomePlan ? "text-rose-500" : "text-emerald-500"}>{formatMoney(budgetIncomeActual)}</span></p>
                  <p className="mt-1 text-sm"><span className="font-semibold">План:</span> {formatMoney(budgetIncomePlan)}</p>
                  <p className="mt-1 text-xs italic text-zinc-500">~{formatMoney(budgetIncomeActual / activeMonthCount(calculatedIncomeTransactions))} / активн. мес.</p>
                </Card>
                <Card className="p-4">
                  <p className="text-sm font-semibold">Обязательные расходы</p>
                  <p className="mt-3 text-sm"><span className="font-semibold">Факт:</span> <span className={mandatoryExpenseActual > mandatoryExpensePlan ? "text-rose-500" : "text-emerald-500"}>{formatMoney(mandatoryExpenseActual)}</span></p>
                  <p className="mt-1 text-sm"><span className="font-semibold">План:</span> {formatMoney(mandatoryExpensePlan)}</p>
                  <p className="mt-1 text-xs italic text-zinc-500">{expensePlan ? Math.round(mandatoryExpensePlan / expensePlan * 100) : 0}% от всего бюджета</p>
                </Card>
                <Card className="p-4">
                  <p className="text-sm font-semibold">Необязательные расходы</p>
                  <p className="mt-3 text-sm"><span className="font-semibold">Факт:</span> <span className={optionalExpenseActual > optionalExpensePlan ? "text-rose-500" : "text-emerald-500"}>{formatMoney(optionalExpenseActual)}</span></p>
                  <p className="mt-1 text-sm"><span className="font-semibold">План:</span> {formatMoney(optionalExpensePlan)}</p>
                  <p className="mt-1 text-xs italic text-zinc-500">{expensePlan ? Math.round(optionalExpensePlan / expensePlan * 100) : 0}% от всего бюджета</p>
                </Card>
                <Card className="p-4">
                  <p className="text-sm font-semibold">Инвестиции и сальдо</p>
                  <p className="mt-3 text-sm"><span className="font-semibold">Инвестиции:</span> {formatMoney(budgetInvestmentActual)}</p>
                  <p className={`mt-1 text-sm font-semibold ${budgetIncomeActual - budgetExpenseActual < 0 ? "text-rose-500" : "text-emerald-500"}`}>
                    Итоговый баланс: {formatMoney(budgetIncomeActual - budgetExpenseActual)}
                  </p>
                  <p className="mt-1 text-xs italic text-zinc-500">(Доходы − расходы)</p>
                </Card>
              </div>

              <Card className="overflow-hidden p-0">
                <div className="border-b border-zinc-200 px-4 py-3 dark:border-white/[0.07]">
                  <h2 className="text-sm font-semibold">Баланс по месяцам · {budgetYear}</h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="min-w-[900px] w-full border-collapse text-xs">
                    <thead>
                      <tr className="text-zinc-500">
                        <th className="sticky left-0 z-10 w-40 bg-white px-4 py-2 text-left font-medium dark:bg-[#111114]">Показатель</th>
                        {budgetMonthLabels.map((month, monthIndex) => <th key={month} className={`min-w-16 px-2 py-2 text-right font-medium ${monthIndex === budgetCurrentMonthIndex ? "border-x border-[#10a37f]/30 bg-[#10a37f]/[0.07] text-[#10a37f]" : ""}`}>{month}</th>)}
                      </tr>
                    </thead>
                    <tbody>
                      {[
                        { label: "Доходы", key: "income", tone: "text-emerald-500" },
                        { label: "Расходы", key: "expense", tone: "text-rose-400" },
                        { label: "Разница (Д − Р)", key: "difference", tone: "" },
                        { label: "Профицит / дефицит", key: "balance", tone: "" },
                      ].map((row) => (
                        <tr key={row.key} className="border-t border-zinc-100 dark:border-white/[0.05]">
                          <th className="sticky left-0 z-10 bg-white px-4 py-2.5 text-left font-medium dark:bg-[#111114]">{row.label}</th>
                          {monthlyBudgetSummaryWithBalance.map((month, monthIndex) => {
                            const value = month[row.key as "income" | "expense" | "difference" | "balance"];
                            const color = row.key === "difference" || row.key === "balance"
                              ? value < 0 ? "text-rose-500" : "text-emerald-500"
                              : row.tone;
                            return <td key={month.label} className={`px-2 py-2.5 text-right tabular-nums ${color} ${monthIndex === budgetCurrentMonthIndex ? "border-x border-[#10a37f]/20 bg-[#10a37f]/[0.035]" : ""}`}>{formatMoney(value)}</td>;
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              <div className="flex h-10 items-center gap-1 overflow-x-auto rounded-lg border border-zinc-200 p-0.5 text-xs dark:border-white/[0.08]">
                {([
                  ["expense", "Расходы"],
                  ["income", "Доходы"],
                  ["investment", "Инвестиции"],
                ] as const).map(([tab, label]) => (
                  <button key={tab} type="button" onClick={() => setBudgetTab(tab)} aria-pressed={budgetTab === tab} className={`h-8 shrink-0 rounded-md px-4 transition ${budgetTab === tab ? "bg-[#10a37f]/10 font-semibold text-[#10a37f]" : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-200"}`}>{label}</button>
                ))}
              </div>

              {categories.length === 0 ? (
                <Card className="py-12 text-center">
                  <p className="text-sm font-medium">Для бюджета нужны категории</p>
                  <p className="mt-1 text-xs text-zinc-500">Создайте категории расходов и доходов в настройках — они появятся здесь автоматически.</p>
                  <button type="button" onClick={() => setActiveNav("Настройки")} className="mt-4 rounded-lg bg-[#10a37f] px-3 py-2 text-sm font-medium text-white">Открыть настройки</button>
                </Card>
              ) : budgetTab === "expense" ? (
                <Card className={budgetMatrixFullscreen
                  ? "fixed inset-3 z-[70] flex flex-col overflow-hidden p-0 shadow-2xl"
                  : "overflow-hidden p-0"}>
                  <div className="flex flex-wrap items-end justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-white/[0.07]">
                    <div>
                      <h2 className="text-sm font-semibold">Расходы · матрица {budgetYear}</h2>
                      <p className="mt-1 text-xs text-zinc-500">Остаток лимита сверху, факт трат снизу. Нажмите на ячейку месяца, чтобы открыть операции.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => setBudgetMatrixFullscreen((current) => !current)} className="flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-[10px] font-medium hover:bg-zinc-50 dark:border-white/[0.08] dark:hover:bg-white/[0.05]" aria-label={budgetMatrixFullscreen ? "Свернуть матрицу" : "Развернуть матрицу на весь экран"}>
                        {budgetMatrixFullscreen ? <X size={14} /> : <Maximize2 size={14} />}
                        {budgetMatrixFullscreen ? "Свернуть" : "На весь экран"}
                      </button>
                      <div className="flex h-8 items-center rounded-lg border border-zinc-200 p-0.5 text-[10px] dark:border-white/[0.08]">
                        {([
                          ["all", "Все"],
                          ["overrun", "Только с перерасходом"],
                          ["mandatory", "Только обязательные"],
                        ] as const).map(([filter, label]) => (
                          <button key={filter} type="button" aria-pressed={budgetExpenseFilter === filter} onClick={() => setBudgetExpenseFilter(filter)} className={`h-7 rounded-md px-2 ${budgetExpenseFilter === filter ? "bg-[#10a37f]/10 font-semibold text-[#10a37f]" : "text-zinc-500"}`}>{label}</button>
                        ))}
                      </div>
                      <TooltipPopup text="Заменить краткосрочный план средним фактом за месяцы с расходами" className="inline-flex" tabIndex={-1}>
                        <button type="button" onClick={fillBudgetPlanFromActual} className="h-8 rounded-lg border border-zinc-200 px-2.5 text-[10px] font-medium hover:bg-zinc-50 dark:border-white/[0.08] dark:hover:bg-white/[0.05]">Заполнить план по факту</button>
                      </TooltipPopup>
                      <button type="button" onClick={() => {
                        if (budgetYear !== new Date().getFullYear() || budgetTab !== "expense") {
                          setBudgetYear(new Date().getFullYear());
                          setBudgetTab("expense");
                        } else {
                          scrollBudgetMatrixToCurrentMonth();
                        }
                      }} className="h-8 rounded-lg border border-zinc-200 px-2.5 text-[10px] font-medium hover:bg-zinc-50 dark:border-white/[0.08] dark:hover:bg-white/[0.05]">До текущего месяца</button>
                    </div>
                  </div>
                  <div ref={budgetMatrixScrollRef} className={budgetMatrixFullscreen ? "min-h-0 flex-1 overflow-y-auto overflow-x-hidden" : "max-h-[70vh] overflow-auto"}>
                    <table className={budgetMatrixFullscreen ? "w-full table-fixed border-collapse text-[10px]" : "min-w-[2580px] w-full border-collapse text-xs"}>
                      <thead className="sticky top-0 z-30 bg-white dark:bg-[#111114]">
                        <tr className="text-zinc-500">
                          <th className={`sticky left-0 z-30 ${budgetMatrixFullscreen ? "w-[170px] px-2" : "w-[250px] px-3"} border-b border-zinc-200 bg-white py-3 text-left font-medium dark:border-white/[0.07] dark:bg-[#111114]`}>Обязательный · категория</th>
                          <th className={`sticky ${budgetMatrixFullscreen ? "left-[170px] w-[56px] px-1" : "left-[250px] w-[90px] px-2"} z-30 border-b border-zinc-200 bg-white py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]`}>Доля</th>
                          <th className={`sticky ${budgetMatrixFullscreen ? "left-[226px] w-[95px] px-1" : "left-[340px] w-[155px] px-2"} z-30 border-b border-zinc-200 bg-white py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]`}>Краткосрочный · мес.</th>
                          <th className={`sticky ${budgetMatrixFullscreen ? "left-[321px] w-[95px] px-1" : "left-[495px] w-[155px] px-2"} z-30 border-b border-zinc-200 bg-white py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]`}>Среднесрочный · год</th>
                          {budgetMonthLabels.map((month, monthIndex) => <th key={month} data-budget-month-index={monthIndex} className={`${budgetMatrixFullscreen ? "min-w-0 px-1" : "min-w-[125px] px-2"} border-b border-zinc-200 py-3 text-right font-medium dark:border-white/[0.07] ${monthIndex === budgetCurrentMonthIndex ? "border-x border-[#10a37f]/30 bg-[#10a37f]/[0.07] text-[#10a37f]" : ""}`}>{month}</th>)}
                          <th className={`sticky ${budgetMatrixFullscreen ? "right-[200px] w-[100px] px-1" : "right-[280px] w-[130px] px-2"} z-30 border-b border-zinc-200 bg-white py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]`}>Среднее / мес.</th>
                          <th className={`sticky ${budgetMatrixFullscreen ? "right-[100px] w-[100px] px-1" : "right-[140px] w-[140px] px-2"} z-30 border-b border-zinc-200 bg-white py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]`}>Расход за год</th>
                          <th className={`sticky right-0 z-30 ${budgetMatrixFullscreen ? "w-[100px] px-1" : "w-[140px] px-2"} border-b border-zinc-200 bg-white py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]`}>Профицит / дефицит</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleExpenseBudgetRows.map(({ category, depth, hasChildren }) => {
                          const rowIds = getRowCategoryIds(category);
                          const planIds = hasChildren ? rowIds.filter((id) => id !== category.id) : [category.id];
                          const monthlyPlan = planIds.reduce((sum, id) => sum + getBudgetPlan(id).monthly, 0);
                          const reserveYear = planIds.reduce((sum, id) => sum + getBudgetPlan(id).reserveYear, 0);
                          const annualPlan = monthlyPlan * 12 + reserveYear;
                          const names = new Set(rowIds.map((id) => categories.find((item) => item.id === id)?.name));
                          const actualYear = expenseTransactions
                            .filter((transaction) => names.has(transaction.category))
                            .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
                          const actualTransactions = expenseTransactions.filter((transaction) => names.has(transaction.category));
                          const averageMonthCount = activeMonthCount(actualTransactions);
                          const share = expensePlan ? annualPlan / expensePlan * 100 : 0;
                          const plan = getBudgetPlan(category.id);
                          return (
                            <tr key={category.id} className="border-b border-zinc-100 last:border-0 dark:border-white/[0.05]">
                              <td className={`sticky left-0 z-20 ${budgetMatrixFullscreen ? "w-[170px] px-2" : "w-[250px] px-3"} bg-white py-2 dark:bg-[#111114]`}>
                                <div className="flex items-center gap-2" style={{ paddingLeft: depth * 20 }}>
                                  {hasChildren ? (
                                    <button type="button" aria-label={`${collapsedBudgetCategories.includes(category.id) ? "Развернуть" : "Свернуть"} ${category.name}`} aria-expanded={!collapsedBudgetCategories.includes(category.id)} onClick={() => setCollapsedBudgetCategories((current) => current.includes(category.id) ? current.filter((id) => id !== category.id) : [...current, category.id])} className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"><ChevronDown size={14} className={collapsedBudgetCategories.includes(category.id) ? "-rotate-90" : ""} /></button>
                                  ) : <span className="w-6 shrink-0" />}
                                  {!hasChildren ? (
                                    <TooltipPopup text="Переключить обязательность расхода" className="inline-flex shrink-0" tabIndex={-1}>
                                      <button type="button" aria-pressed={plan.mandatory} onClick={() => toggleBudgetMandatory(category.id)} className={`shrink-0 rounded-full px-2 py-1 text-[10px] ${plan.mandatory ? "bg-[#10a37f]/10 font-medium text-[#10a37f]" : "bg-zinc-100 text-zinc-500 dark:bg-white/[0.06]"}`}>{plan.mandatory ? "Да" : "Нет"}</button>
                                    </TooltipPopup>
                                  ) : <span className="w-7 shrink-0" />}
                                  <TooltipPopup text={category.name} className="min-w-0 flex-1 truncate" tabIndex={-1}>
                                    <span className={`block truncate ${hasChildren ? "font-semibold" : ""}`}>{category.name}</span>
                                  </TooltipPopup>
                                </div>
                              </td>
                              <td className={`sticky ${budgetMatrixFullscreen ? "left-[170px] w-[56px] px-1" : "left-[250px] w-[90px] px-2"} z-20 bg-white py-2 text-right tabular-nums text-zinc-500 dark:bg-[#111114]`}>{share.toFixed(0)}%</td>
                              <td className={`sticky ${budgetMatrixFullscreen ? "left-[226px] w-[95px] px-1" : "left-[340px] w-[155px] px-2"} z-20 bg-white py-2 text-right dark:bg-[#111114]`}>
                                {!hasChildren ? (
                                  editingBudgetPlan?.categoryId === category.id && editingBudgetPlan.field === "monthly" ? (
                                    <input autoFocus type="number" min="0" step="100" aria-label={`Месячный план: ${category.name}`} value={editingBudgetPlan.value} onChange={(event) => setEditingBudgetPlan({ ...editingBudgetPlan, value: event.target.value })} onBlur={() => {
                                      const amount = Number(editingBudgetPlan.value);
                                      if (Number.isFinite(amount) && amount >= 0) updateBudgetPlan(category.id, "monthly", amount);
                                      else setBudgetError("Введите неотрицательную сумму месячного плана");
                                      setEditingBudgetPlan(null);
                                    }} onKeyDown={(event) => {
                                      if (event.key === "Enter") event.currentTarget.blur();
                                      if (event.key === "Escape") setEditingBudgetPlan(null);
                                    }} className={`${budgetMatrixFullscreen ? "w-full" : "w-28"} rounded border border-[#10a37f]/40 bg-transparent px-1 py-1 text-right tabular-nums outline-none focus:ring-2 focus:ring-[#10a37f]/20`} />
                                  ) : <button type="button" onClick={() => setEditingBudgetPlan({ categoryId: category.id, field: "monthly", value: String(plan.monthly) })} className="max-w-full truncate rounded px-1 py-1 font-medium tabular-nums hover:bg-[#10a37f]/[0.08]">{formatMoney(plan.monthly)}</button>
                                ) : <span className="text-zinc-500">{formatMoney(monthlyPlan)}</span>}
                                <span className="block text-[10px] text-zinc-500">год: {formatMoney(monthlyPlan * 12)}</span>
                              </td>
                              <td className={`sticky ${budgetMatrixFullscreen ? "left-[321px] w-[95px] px-1" : "left-[495px] w-[155px] px-2"} z-20 bg-white py-2 text-right dark:bg-[#111114]`}>
                                {!hasChildren ? (
                                  editingBudgetPlan?.categoryId === category.id && editingBudgetPlan.field === "reserveYear" ? (
                                    <input autoFocus type="number" min="0" step="100" aria-label={`Среднесрочный план за год: ${category.name}`} value={editingBudgetPlan.value} onChange={(event) => setEditingBudgetPlan({ ...editingBudgetPlan, value: event.target.value })} onBlur={() => {
                                      const amount = Number(editingBudgetPlan.value);
                                      if (Number.isFinite(amount) && amount >= 0) updateBudgetPlan(category.id, "reserveYear", amount);
                                      else setBudgetError("Введите неотрицательную сумму годового резерва");
                                      setEditingBudgetPlan(null);
                                    }} onKeyDown={(event) => {
                                      if (event.key === "Enter") event.currentTarget.blur();
                                      if (event.key === "Escape") setEditingBudgetPlan(null);
                                    }} className={`${budgetMatrixFullscreen ? "w-full" : "w-28"} rounded border border-[#10a37f]/40 bg-transparent px-1 py-1 text-right tabular-nums outline-none focus:ring-2 focus:ring-[#10a37f]/20`} />
                                  ) : <button type="button" onClick={() => setEditingBudgetPlan({ categoryId: category.id, field: "reserveYear", value: String(plan.reserveYear) })} className="max-w-full truncate rounded px-1 py-1 font-medium tabular-nums hover:bg-[#10a37f]/[0.08]">{formatMoney(plan.reserveYear)}</button>
                                ) : <span className="text-zinc-500">{formatMoney(reserveYear)}</span>}
                                <span className="block text-[10px] text-zinc-500">мес.: {formatMoney(reserveYear / 12)}</span>
                              </td>
                              {budgetMonthLabels.map((month, monthIndex) => {
                                const actual = getRowMonthlyActual(category, monthIndex, "expense");
                                const monthLimit = monthlyPlan + reserveYear / 12;
                                const remaining = monthLimit - actual;
                                return (
                                  <td key={month} data-budget-month-index={monthIndex} className={`border-l border-zinc-100 ${budgetMatrixFullscreen ? "px-0.5" : "px-2"} py-2 text-right dark:border-white/[0.04] ${monthIndex === budgetCurrentMonthIndex ? "border-x border-[#10a37f]/20 bg-[#10a37f]/[0.035]" : ""}`}>
                                    <button type="button" onClick={() => setSelectedBudgetCell({ categoryId: category.id, month: monthIndex })} className="block w-full rounded px-0.5 py-1 text-right transition hover:bg-zinc-100 dark:hover:bg-white/[0.05]">
                                      <span className={`block truncate font-semibold tabular-nums ${remaining < 0 ? "text-rose-500" : "text-emerald-500"}`}>{remaining < 0 ? "−" : "+"}{formatMoney(Math.abs(remaining))}</span>
                                      <span className={`mt-0.5 block truncate text-[10px] tabular-nums ${actual > monthLimit ? "text-rose-500" : "text-emerald-500"}`}>{formatMoney(actual)}</span>
                                    </button>
                                  </td>
                                );
                              })}
                              <td className={`sticky ${budgetMatrixFullscreen ? "right-[200px] w-[100px] px-1" : "right-[280px] w-[130px] px-2"} z-20 bg-white py-2 text-right tabular-nums dark:bg-[#111114]`}>{formatMoney(actualYear / averageMonthCount)}</td>
                              <td className={`sticky ${budgetMatrixFullscreen ? "right-[100px] w-[100px] px-1" : "right-[140px] w-[140px] px-2"} z-20 bg-white py-2 text-right tabular-nums dark:bg-[#111114] ${actualYear > annualPlan ? "text-rose-500" : "text-emerald-500"}`}>{formatMoney(actualYear)}</td>
                              <td className={`sticky right-0 z-20 ${budgetMatrixFullscreen ? "w-[100px] px-1" : "w-[140px] px-2"} bg-white py-2 text-right font-semibold tabular-nums dark:bg-[#111114] ${annualPlan - actualYear < 0 ? "text-rose-500" : "text-emerald-500"}`}>
                                <span className="block">{annualPlan - actualYear < 0 ? "−" : "+"}{formatMoney(Math.abs(annualPlan - actualYear))}</span>
                                <span className="mt-1 block h-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]"><span className={`block h-full rounded-full ${actualYear > annualPlan ? "bg-rose-500" : "bg-emerald-500"}`} style={{ width: `${annualPlan > 0 ? Math.min(100, actualYear / annualPlan * 100) : 0}%` }} /></span>
                              </td>
                            </tr>
                          );
                        })}
                        {visibleExpenseBudgetRows.length === 0 && <tr><td colSpan={20} className="px-4 py-10 text-center text-sm text-zinc-500">{expenseBudgetRows.length === 0 ? "Нет категорий расходов. Добавьте их в разделе «Настройки»." : budgetExpenseFilter === "mandatory" ? "Нет обязательных расходов." : "Категорий с перерасходом нет."}</td></tr>}
                        <tr className="sticky bottom-0 z-30 border-t border-zinc-200 bg-zinc-50/95 font-semibold shadow-[0_-5px_12px_rgba(0,0,0,.06)] backdrop-blur dark:border-white/[0.08] dark:bg-[#151518]/95">
                          <td className={`sticky left-0 z-20 ${budgetMatrixFullscreen ? "w-[170px] px-2" : "w-[250px] px-3"} bg-zinc-50 py-3 dark:bg-[#151518]`}>Итого расходы</td>
                          <td className={`sticky ${budgetMatrixFullscreen ? "left-[170px] w-[56px] px-1" : "left-[250px] w-[90px] px-2"} z-20 bg-zinc-50 py-3 text-right dark:bg-[#151518]`}>100%</td>
                          <td className={`sticky ${budgetMatrixFullscreen ? "left-[226px] w-[95px] px-1" : "left-[340px] w-[155px] px-2"} z-20 bg-zinc-50 py-3 text-right dark:bg-[#151518]`}>{formatMoney(expenseShortTermMonthly)}<span className="block text-[10px] font-normal text-zinc-500">год: {formatMoney(expenseShortTermYear)}</span></td>
                          <td className={`sticky ${budgetMatrixFullscreen ? "left-[321px] w-[95px] px-1" : "left-[495px] w-[155px] px-2"} z-20 bg-zinc-50 py-3 text-right dark:bg-[#151518]`}>{formatMoney(expenseMediumTermYear)}<span className="block text-[10px] font-normal text-zinc-500">мес.: {formatMoney(expenseMediumTermMonthly)}</span></td>
                          {budgetMonthLabels.map((month, monthIndex) => {
                            const summary = monthlyBudgetSummary.find((item) => item.label === month);
                            const monthActual = expenseTransactions.filter((transaction) => new Date(transaction.date).getMonth() === monthIndex).reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
                            const monthPlan = expenseMonthlyPlan;
                            const remaining = monthPlan - monthActual;
                            return <td key={month} data-budget-month-index={monthIndex} className={`${budgetMatrixFullscreen ? "px-0.5" : "px-2"} py-3 text-right ${monthIndex === budgetCurrentMonthIndex ? "border-x border-[#10a37f]/20 bg-[#10a37f]/[0.035]" : ""}`}><span className={`block truncate ${remaining < 0 ? "text-rose-500" : "text-emerald-500"}`}>{remaining < 0 ? "−" : "+"}{formatMoney(Math.abs(remaining))}</span><span className={`block truncate text-[10px] font-normal ${monthActual > monthPlan ? "text-rose-500" : "text-emerald-500"}`}>{formatMoney(summary?.expense || 0)}</span></td>;
                          })}
                          <td className={`sticky ${budgetMatrixFullscreen ? "right-[200px] w-[100px] px-1" : "right-[280px] w-[130px] px-2"} z-20 bg-zinc-50 py-3 text-right dark:bg-[#151518]`}>{formatMoney(budgetExpenseActual / activeMonthCount(expenseTransactions))}</td>
                          <td className={`sticky ${budgetMatrixFullscreen ? "right-[100px] w-[100px] px-1" : "right-[140px] w-[140px] px-2"} z-20 bg-zinc-50 py-3 text-right dark:bg-[#151518] ${budgetExpenseActual > expensePlan ? "text-rose-500" : "text-emerald-500"}`}>{formatMoney(budgetExpenseActual)}</td>
                          <td className={`sticky right-0 z-20 ${budgetMatrixFullscreen ? "w-[100px] px-1" : "w-[140px] px-2"} bg-zinc-50 py-3 text-right dark:bg-[#151518] ${expensePlan - budgetExpenseActual < 0 ? "text-rose-500" : "text-emerald-500"}`}>
                            <span className="block">{expensePlan - budgetExpenseActual < 0 ? "−" : "+"}{formatMoney(Math.abs(expensePlan - budgetExpenseActual))}</span>
                            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-white/[0.08]"><span className={`block h-full rounded-full ${budgetExpenseActual > expensePlan ? "bg-rose-500" : "bg-emerald-500"}`} style={{ width: `${expensePlan > 0 ? Math.min(100, budgetExpenseActual / expensePlan * 100) : 0}%` }} /></span>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </Card>
              ) : (
                <Card className="overflow-hidden p-0">
                  <div className="border-b border-zinc-200 px-4 py-3 dark:border-white/[0.07]">
                    <h2 className="text-sm font-semibold">{budgetTab === "income" ? "Доходы" : "Инвестиции"} · {budgetYear}</h2>
                    <p className="mt-1 text-xs text-zinc-500">{budgetTab === "income" ? "Поступления по созданным категориям" : "Расходы по категориям типа «Инвестиции» и категориям с названиями «Брокер» или «Портфель»"}</p>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="min-w-[2180px] w-full border-collapse text-xs">
                      <thead>
                        <tr className="text-zinc-500">
                          <th className="sticky left-0 z-20 w-[260px] border-b border-zinc-200 bg-white px-4 py-3 text-left font-medium dark:border-white/[0.07] dark:bg-[#111114]">Источник</th>
                          {budgetTab === "income" && <th className="sticky left-[260px] z-20 w-[130px] border-b border-zinc-200 bg-white px-2 py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]">План / мес.</th>}
                          {budgetMonthLabels.map((month, monthIndex) => <th key={month} className={`min-w-[125px] border-b border-zinc-200 px-2 py-3 text-right font-medium dark:border-white/[0.07] ${monthIndex === budgetCurrentMonthIndex ? "border-x border-[#10a37f]/30 bg-[#10a37f]/[0.07] text-[#10a37f]" : ""}`}>{month}</th>)}
                          <th className="sticky right-[140px] z-20 w-[140px] border-b border-zinc-200 bg-white px-2 py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]">{budgetTab === "income" ? "Средний доход / мес." : "Средние вложения / мес."}</th>
                          <th className="sticky right-0 z-20 w-[140px] border-b border-zinc-200 bg-white px-2 py-3 text-right font-medium dark:border-white/[0.07] dark:bg-[#111114]">Итого за год</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(budgetTab === "income" ? incomeBudgetRows : investmentBudgetRows).map(({ category, depth, hasChildren }) => {
                          const rowIds = getRowCategoryIds(category);
                          const rowNames = new Set(rowIds.map((id) => categories.find((item) => item.id === id)?.name));
                          const actualYear = budgetYearTransactions
                            .filter((transaction) => transaction.kind === (budgetTab === "income" ? "income" : "expense") && rowNames.has(transaction.category))
                            .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
                          const actualTransactions = budgetYearTransactions
                            .filter((transaction) => transaction.kind === (budgetTab === "income" ? "income" : "expense") && rowNames.has(transaction.category));
                          const averageMonthCount = activeMonthCount(actualTransactions);
                          const planIds = hasChildren ? rowIds.filter((id) => id !== category.id) : [category.id];
                          const rowMonthlyPlan = planIds.reduce((sum, id) => sum + getBudgetPlan(id).monthly, 0);
                          const plan = getBudgetPlan(category.id);
                          return (
                            <tr key={category.id} className="border-b border-zinc-100 last:border-0 dark:border-white/[0.05]">
                              <td className="sticky left-0 z-10 bg-white px-4 py-2 dark:bg-[#111114]">
                                <div className="flex items-center gap-2" style={{ paddingLeft: depth * 20 }}>
                                  {hasChildren ? <button type="button" aria-label={`${collapsedBudgetCategories.includes(category.id) ? "Развернуть" : "Свернуть"} ${category.name}`} aria-expanded={!collapsedBudgetCategories.includes(category.id)} onClick={() => setCollapsedBudgetCategories((current) => current.includes(category.id) ? current.filter((id) => id !== category.id) : [...current, category.id])} className="grid h-6 w-6 shrink-0 place-items-center rounded text-zinc-400 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"><ChevronDown size={14} className={collapsedBudgetCategories.includes(category.id) ? "-rotate-90" : ""} /></button> : <span className="w-6 shrink-0" />}
                                  <span className={`${hasChildren ? "font-semibold" : ""} ${budgetTab === "income" && !plan.includeInIncomeTotal ? "text-zinc-400" : ""}`}>{category.name}</span>
                                </div>
                                {budgetTab === "income" && !hasChildren && (
                                  <button type="button" aria-pressed={plan.includeInIncomeTotal} onClick={() => toggleIncomeCalculation(category.id)} className={`ml-8 mt-0.5 text-[10px] ${plan.includeInIncomeTotal ? "text-zinc-400 hover:text-[#10a37f]" : "text-zinc-400"}`}>
                                    {plan.includeInIncomeTotal ? "Учитывать в итогах" : "Не идёт в расчёт · включить"}
                                  </button>
                                )}
                              </td>
                              {budgetTab === "income" && (
                                <td className="sticky left-[260px] z-10 bg-white px-2 py-2 text-right dark:bg-[#111114]">
                                  {!hasChildren ? (
                                    editingBudgetPlan?.categoryId === category.id && editingBudgetPlan.field === "monthly" ? (
                                      <input autoFocus type="number" min="0" step="100" aria-label={`Месячный план дохода: ${category.name}`} value={editingBudgetPlan.value} onChange={(event) => setEditingBudgetPlan({ ...editingBudgetPlan, value: event.target.value })} onBlur={() => {
                                        const amount = Number(editingBudgetPlan.value);
                                        if (Number.isFinite(amount) && amount >= 0) updateBudgetPlan(category.id, "monthly", amount);
                                        else setBudgetError("Введите неотрицательную сумму плана дохода");
                                        setEditingBudgetPlan(null);
                                      }} onKeyDown={(event) => {
                                        if (event.key === "Enter") event.currentTarget.blur();
                                        if (event.key === "Escape") setEditingBudgetPlan(null);
                                      }} className="w-24 rounded border border-[#10a37f]/40 bg-transparent px-2 py-1 text-right tabular-nums outline-none focus:ring-2 focus:ring-[#10a37f]/20" />
                                    ) : <button type="button" onClick={() => setEditingBudgetPlan({ categoryId: category.id, field: "monthly", value: String(plan.monthly) })} className="rounded px-1 py-1 font-medium tabular-nums hover:bg-[#10a37f]/[0.08]">{formatMoney(plan.monthly)}</button>
                                  ) : <span className="text-zinc-500">{formatMoney(rowMonthlyPlan)}</span>}
                                  <span className="block text-[10px] text-zinc-500">год: {formatMoney(rowMonthlyPlan * 12)}</span>
                                </td>
                              )}
                              {budgetMonthLabels.map((month, monthIndex) => {
                                const value = getRowMonthlyActual(category, monthIndex, budgetTab === "income" ? "income" : "expense");
                                const valueColor = budgetTab === "income"
                                  ? !plan.includeInIncomeTotal ? "text-zinc-400" : value > rowMonthlyPlan ? "text-rose-500" : "text-emerald-500"
                                  : "";
                                return <td key={month} className={`px-2 py-2 text-right ${monthIndex === budgetCurrentMonthIndex ? "border-x border-[#10a37f]/20 bg-[#10a37f]/[0.035]" : ""}`}><button type="button" onClick={() => setSelectedBudgetCell({ categoryId: category.id, month: monthIndex })} className={`w-full rounded px-1 py-1 text-right tabular-nums hover:bg-zinc-100 dark:hover:bg-white/[0.05] ${valueColor}`}>{formatMoney(value)}</button></td>;
                              })}
                              <td className="sticky right-[140px] z-10 bg-white px-2 py-2 text-right tabular-nums dark:bg-[#111114]">{formatMoney(actualYear / averageMonthCount)}</td>
                              <td className={`sticky right-0 z-10 bg-white px-2 py-2 text-right font-semibold tabular-nums dark:bg-[#111114] ${budgetTab === "income" ? !plan.includeInIncomeTotal ? "text-zinc-400" : actualYear > rowMonthlyPlan * 12 ? "text-rose-500" : "text-emerald-500" : ""}`}>{formatMoney(actualYear)}</td>
                            </tr>
                          );
                        })}
                        {(budgetTab === "income" ? incomeBudgetRows : investmentBudgetRows).length === 0 && <tr><td colSpan={budgetTab === "income" ? 16 : 15} className="px-4 py-10 text-center text-sm text-zinc-500">{budgetTab === "income" ? "Нет категорий доходов." : "Нет категорий типа «Инвестиции» и категорий с названиями «Инвестиции», «Брокер» или «Портфель»."}</td></tr>}
                        <tr className="border-t border-zinc-200 bg-zinc-50/70 font-semibold dark:border-white/[0.08] dark:bg-white/[0.025]">
                          <td className="sticky left-0 z-10 bg-zinc-50 px-4 py-3 dark:bg-[#151518]">Итого</td>
                          {budgetTab === "income" && <td className="sticky left-[260px] z-10 bg-zinc-50 px-2 py-3 text-right dark:bg-[#151518]">{formatMoney(budgetIncomePlan / 12)}<span className="block text-[10px] font-normal text-zinc-500">год: {formatMoney(budgetIncomePlan)}</span></td>}
                          {budgetMonthLabels.map((month, monthIndex) => {
                            const monthTotal = (budgetTab === "income" ? calculatedIncomeTransactions : investmentTransactions)
                              .filter((transaction) => new Date(transaction.date).getMonth() === monthIndex)
                              .reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0);
                            return <td key={month} className={`px-2 py-3 text-right tabular-nums ${monthIndex === budgetCurrentMonthIndex ? "border-x border-[#10a37f]/20 bg-[#10a37f]/[0.035]" : ""} ${budgetTab === "income" ? monthTotal > budgetIncomePlan / 12 ? "text-rose-500" : "text-emerald-500" : ""}`}>{formatMoney(monthTotal)}</td>;
                          })}
                          <td className="sticky right-[140px] z-10 bg-zinc-50 px-2 py-3 text-right dark:bg-[#151518]">{formatMoney((budgetTab === "income" ? budgetIncomeActual / activeMonthCount(calculatedIncomeTransactions) : budgetInvestmentActual / activeMonthCount(investmentTransactions)))}</td>
                          <td className={`sticky right-0 z-10 bg-zinc-50 px-2 py-3 text-right dark:bg-[#151518] ${budgetTab === "income" ? budgetIncomeActual > budgetIncomePlan ? "text-rose-500" : "text-emerald-500" : ""}`}>{formatMoney(budgetTab === "income" ? budgetIncomeActual : budgetInvestmentActual)}</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}

              {selectedBudgetCell && selectedBudgetCategory && (
                <div className="fixed inset-0 z-50 bg-black/40" onMouseDown={(event) => event.target === event.currentTarget && setSelectedBudgetCell(null)}>
                  <aside role="dialog" aria-modal="true" aria-label={`Операции: ${selectedBudgetCategory.name}`} className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#111114]">
                    <div className="flex items-start justify-between gap-3 border-b border-zinc-200 p-5 dark:border-white/[0.07]">
                      <div>
                        <h2 className="font-semibold">{selectedBudgetCategory.name}</h2>
                        <p className="mt-1 text-sm text-zinc-500">{budgetMonthLabels[selectedBudgetCell.month]} {budgetYear} · операции</p>
                      </div>
                      <button type="button" onClick={() => setSelectedBudgetCell(null)} aria-label="Закрыть список операций" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"><X size={18} /></button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-5">
                      {selectedBudgetTransactions.length ? (
                        <ul className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                          {selectedBudgetTransactions.map((transaction) => (
                            <li key={transaction.id} className="flex items-center justify-between gap-3 py-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium">{transaction.title}</p>
                                <p className="mt-1 text-xs text-zinc-500">{formatShortDate(transaction.date)} · {transaction.category}</p>
                              </div>
                              <span className={`shrink-0 text-sm font-semibold tabular-nums ${transaction.kind === "income" ? "text-emerald-500" : "text-rose-400"}`}>{formatMoney(Math.abs(transaction.amount))}</span>
                            </li>
                          ))}
                        </ul>
                      ) : <p className="py-10 text-center text-sm text-zinc-500">В этой категории за месяц нет операций.</p>}
                    </div>
                    <div className="border-t border-zinc-200 p-5 dark:border-white/[0.07]">
                      <button type="button" onClick={() => { setSelectedBudgetCell(null); setActiveNav("Операции"); }} className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium hover:bg-zinc-50 dark:border-white/[0.08] dark:hover:bg-white/[0.05]">Открыть все операции</button>
                    </div>
                  </aside>
                </div>
              )}
            </section>
          )}

          {activeNav === "Цели" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold">Цели</h1>
                  <p className="mt-1 text-sm text-zinc-500">Долгосрочные накопления и контроль темпа</p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingGoal(null);
                    setGoalForm({ name: "", target: "", currency: "RUB", deadline: "", linkedType: "manual", linkedId: "", startValue: "", color: "#10a37f" });
                    setGoalModalOpen(true);
                  }}
                  className="flex h-9 items-center gap-2 rounded-lg bg-[#10a37f] px-3 text-sm font-medium text-white"
                >
                  <Plus size={16} /> Новая цель
                </button>
              </div>

              <div className="grid gap-3 md:grid-cols-3">
                <Card>
                  <p className="text-xs text-zinc-500">Всего в целях</p>
                  <p className="mt-2 text-xl font-semibold">{formatMoney(activeGoals.reduce((sum, goal) => sum + convertGoalCurrency(goalProgress(goal), goal.currency, "RUB"), 0), "RUB")}</p>
                </Card>
                <Card>
                  <p className="text-xs text-zinc-500">План на этот месяц</p>
                  <p className="mt-2 text-xl font-semibold">
                    {formatMoney(activeGoals.reduce((sum, goal) => sum + convertGoalCurrency(goalMonthlyContributions(goal), goal.currency, "RUB"), 0), "RUB")}
                  </p>
                </Card>
                <Card>
                  <p className="text-xs text-zinc-500">Ближайшая цель</p>
                  {activeGoals.filter((goal) => goal.deadline).sort((a, b) => (a.deadline || "").localeCompare(b.deadline || ""))[0] ? (() => {
                    const nearest = activeGoals.filter((goal) => goal.deadline).sort((a, b) => (a.deadline || "").localeCompare(b.deadline || ""))[0];
                    const days = Math.max(0, Math.ceil((new Date(`${nearest.deadline}T12:00:00`).getTime() - Date.now()) / 86400000));
                    return <p className="mt-2 truncate text-sm font-semibold">{nearest.name}<span className="mt-1 block text-xs font-normal text-zinc-500">{days === 0 ? "сегодня" : `через ${days} дн.`}</span></p>;
                  })() : <p className="mt-2 text-sm text-zinc-500">Нет целей с дедлайном</p>}
                </Card>
              </div>

              <div className="flex h-9 items-center gap-1 rounded-lg border border-zinc-200 p-0.5 text-xs dark:border-white/[0.08]">
                <button type="button" onClick={() => setGoalArchiveView(false)} className={`h-8 rounded-md px-3 ${!goalArchiveView ? "bg-[#10a37f]/10 font-semibold text-[#10a37f]" : "text-zinc-500"}`}>Активные</button>
                <button type="button" onClick={() => setGoalArchiveView(true)} className={`h-8 rounded-md px-3 ${goalArchiveView ? "bg-[#10a37f]/10 font-semibold text-[#10a37f]" : "text-zinc-500"}`}>Архив / достигнутые</button>
              </div>

              {!goalArchiveView ? (
                activeGoals.length === 0 ? (
                  <Card className="py-12 text-center">
                    <Target size={28} className="mx-auto text-zinc-300" />
                    <p className="mt-3 text-sm font-medium">Пока нет активных целей</p>
                    <p className="mt-1 text-xs text-zinc-500">Создайте цель и привяжите счёт или портфель</p>
                  </Card>
                ) : (
                  <div className="grid gap-3 lg:grid-cols-2 xl:grid-cols-3">
                    {activeGoals.map((goal) => {
                      const progress = goalProgress(goal);
                      const percent = goal.target > 0 ? Math.min(100, progress / goal.target * 100) : 0;
                      const status = goalStatus(goal);
                      const statusClass = status.tone === "positive" ? "text-emerald-500" : status.tone === "warning" ? "text-amber-500" : status.tone === "plan" ? "text-[#10a37f]" : "text-zinc-500";
                      return (
                        <Card key={goal.id} className="cursor-pointer transition hover:border-[#10a37f]/30">
                          <button type="button" className="w-full text-left" onClick={() => { setSelectedGoal(goal); setGoalQuickError(""); setGoalQuickAmount(""); setGoalQuickComment(""); }}>
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ backgroundColor: `${goal.color}18`, color: goal.color }}>
                                  <Target size={19} />
                                </div>
                                <div className="min-w-0">
                                  <p className="truncate text-sm font-semibold">{goal.name}</p>
                                  <p className="mt-1 text-xs text-zinc-500">{goal.deadline ? `До ${new Date(`${goal.deadline}T12:00:00`).toLocaleDateString("ru-RU")}` : "Без дедлайна"}</p>
                                </div>
                              </div>
                              <span className="text-lg font-bold" style={{ color: goal.color }}>{Math.round(percent)}%</span>
                            </div>
                            <div className="mt-4 flex items-end justify-between gap-3">
                              <p className="text-sm font-semibold">{formatMoney(progress, goal.currency)}</p>
                              <p className="text-xs text-zinc-500">из {formatMoney(goal.target, goal.currency)}</p>
                            </div>
                            <div className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.08]">
                              <div className="h-full rounded-full transition-all" style={{ width: `${percent}%`, backgroundColor: goal.color }} />
                            </div>
                          </button>
                          <div className="mt-3 flex items-center justify-between gap-2 border-t border-zinc-100 pt-3 dark:border-white/[0.06]">
                            <p className={`text-xs ${statusClass}`}>{status.label}{status.monthly !== null ? ` • ${formatMoney(status.monthly, goal.currency)}/мес` : ""}</p>
                            <button
                              type="button"
                              onClick={() => { setSelectedGoal(goal); setGoalQuickError(""); setGoalQuickAmount(""); setGoalQuickComment(""); }}
                              className="flex h-8 items-center gap-1.5 rounded-lg border border-zinc-200 px-2.5 text-xs font-medium hover:border-[#10a37f]/40 hover:text-[#10a37f] dark:border-white/[0.09]"
                            >
                              <Plus size={14} /> Пополнить
                            </button>
                          </div>
                        </Card>
                      );
                    })}
                  </div>
                )
              ) : (
                archivedGoals.length === 0 ? (
                  <Card className="py-12 text-center"><Archive size={28} className="mx-auto text-zinc-300" /><p className="mt-3 text-sm text-zinc-500">Архив пока пуст</p></Card>
                ) : (
                  <div className="divide-y divide-zinc-100 rounded-[18px] border border-[#eaecf0] bg-white px-5 dark:divide-white/[0.06] dark:border-white/[0.07] dark:bg-[#111114]">
                    {archivedGoals.map((goal) => (
                      <div key={goal.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <CheckCircle2 size={18} className="shrink-0 text-[#10a37f]" />
                          <div className="min-w-0"><p className="truncate text-sm font-medium">{goal.name}</p><p className="mt-1 text-xs text-zinc-500">Старт {new Date(goal.createdAt).toLocaleDateString("ru-RU")}{goal.completedAt ? ` · достигнута ${new Date(goal.completedAt).toLocaleDateString("ru-RU")}` : " · в архиве"}</p></div>
                        </div>
                        <div className="ml-auto flex items-center gap-2">
                          <p className="mr-1 shrink-0 text-sm font-semibold">{formatMoney(goal.target, goal.currency)}</p>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingGoal(goal);
                              setGoalForm({ name: goal.name, target: String(goal.target), currency: goal.currency, deadline: goal.deadline, linkedType: goal.linkedType, linkedId: goal.linkedId, startValue: String(goal.startValue), color: goal.color });
                              setGoalModalOpen(true);
                            }}
                            className="grid h-8 w-8 place-items-center rounded-lg border border-zinc-200 text-zinc-500 hover:border-[#10a37f]/40 hover:text-[#10a37f] dark:border-white/[0.09]"
                            aria-label={`Редактировать цель ${goal.name}`}
                            title="Редактировать"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            onClick={() => setGoals((items) => items.map((item) => item.id === goal.id ? { ...item, archived: false, completedAt: null } : item))}
                            className="h-8 rounded-lg border border-zinc-200 px-2.5 text-xs dark:border-white/[0.09]"
                            title="Вернуть в активные"
                          >
                            Вернуть
                          </button>
                          <button
                            type="button"
                            onClick={() => setGoalDeleteTarget(goal)}
                            className="grid h-8 w-8 place-items-center rounded-lg border border-rose-500/30 text-rose-500"
                            aria-label={`Удалить цель ${goal.name}`}
                            title="Удалить"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}
            </section>
          )}

          {activeNav === "Инвестиции" && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold">Инвестиции</h1>
                  <p className="mt-1 text-sm text-zinc-500">{investmentPage === "portfolio" ? "Портфели и позиции из T-Invest" : "История операций брокерских счетов T-Invest"}</p>
                </div>
                {brokerConfigured && <button onClick={() => setBrokerRefreshKey((key) => key + 1)} disabled={investmentPage === "operations" ? brokerOperationsLoading : brokerPortfolioLoading} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm disabled:opacity-50 dark:border-white/[0.08]">{(investmentPage === "operations" ? brokerOperationsLoading : brokerPortfolioLoading) ? "Обновление..." : "Обновить данные"}</button>}
              </div>
              <div className="flex gap-2 border-b border-zinc-200 dark:border-white/[0.08]">
                <button onClick={() => setInvestmentPage("portfolio")} aria-current={investmentPage === "portfolio" ? "page" : undefined} className={`border-b-2 px-3 py-2 text-sm ${investmentPage === "portfolio" ? "border-[#10a37f] font-medium text-[#10a37f]" : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"}`}>Портфель</button>
                <button onClick={() => setInvestmentPage("operations")} aria-current={investmentPage === "operations" ? "page" : undefined} className={`border-b-2 px-3 py-2 text-sm ${investmentPage === "operations" ? "border-[#10a37f] font-medium text-[#10a37f]" : "border-transparent text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"}`}>Операции</button>
              </div>
              <div hidden={investmentPage === "operations"}>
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
                    <Card><p className="text-xs text-zinc-500">Ожидаемая доходность</p><p className={`mt-2 text-xl font-semibold ${brokerPortfolio.total_yield_rub >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{visibleMoneySign(brokerPortfolio.total_yield_rub > 0 ? "+" : "")}{formatMoney(brokerPortfolio.total_yield_rub)}</p></Card>
                    <Card><p className="text-xs text-zinc-500">Счета · позиции</p><p className="mt-2 text-xl font-semibold">{brokerPortfolio.accounts.length} · {brokerPortfolio.positions.length}</p></Card>
                  </div>
                  {brokerPortfolio.accounts.length > 0 && (
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                      {brokerPortfolio.accounts.map((account) => (
                        <Card key={account.id}>
                          <p className="truncate text-sm font-medium">{account.name}</p>
                          <p className="mt-2 text-lg font-semibold">{formatMoney(account.value_rub)}</p>
                          <p className={`mt-1 text-xs ${account.yield_rub >= 0 ? "text-emerald-500" : "text-rose-500"}`}>Доходность: {visibleMoneySign(account.yield_rub > 0 ? "+" : "")}{formatMoney(account.yield_rub)}</p>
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
                                <td className={`py-3 text-right ${position.yield_rub >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{visibleMoneySign(position.yield_rub > 0 ? "+" : "")}{formatMoney(position.yield_rub)}</td>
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
              </div>
              {investmentPage === "operations" && (
                !brokerConfigured ? (
                  <Card><div className="py-8 text-center"><p className="text-sm font-medium">Подключите T-Invest</p><p className="mt-2 text-sm text-zinc-500">Сохраните токен только для чтения в настройках, чтобы загрузить операции.</p><button onClick={() => setActiveNav("Настройки")} className="mt-4 h-9 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white">Открыть настройки</button></div></Card>
                ) : brokerOperationsLoading && brokerOperations.length === 0 ? (
                  <Card><p className="py-10 text-center text-sm text-zinc-500">Загружаем операции…</p></Card>
                ) : brokerOperationsError ? (
                  <Card><p role="alert" className="text-sm text-rose-500">{brokerOperationsError}</p><button onClick={() => setBrokerRefreshKey((key) => key + 1)} className="mt-3 h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.08]">Повторить загрузку</button></Card>
                ) : (
                  <Card>
                    <div className="space-y-3 border-b border-zinc-100 pb-3 dark:border-white/[0.06]">
                      <div className="flex items-center justify-between gap-3">
                        <h2 className="text-sm font-semibold">Все операции</h2>
                        <span className="text-xs text-zinc-500">{filteredBrokerOperations.length} записей</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {[
                          ["all", "Все время"],
                          ["today", "Сегодня"],
                          ["month", "Текущий месяц"],
                          ["last_month", "Прошлый месяц"],
                          ["year", "Год"],
                          ["custom", "Период"],
                        ].map(([period, label]) => (
                          <button key={period} onClick={() => setBrokerOperationPeriod(period)} className={`h-9 rounded-lg px-3 text-xs ${brokerOperationPeriod === period ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>
                            {period === "custom" && <CalendarDays className="mr-1 inline" size={13} />}{label}
                          </button>
                        ))}
                        {brokerOperationPeriod === "custom" && <>
                          <input type="date" aria-label="Начало периода брокерских операций" value={brokerOperationFrom} onChange={(event) => setBrokerOperationFrom(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-transparent px-2 text-xs dark:border-white/[0.08]" />
                          <span className="text-xs text-zinc-500">—</span>
                          <input type="date" aria-label="Конец периода брокерских операций" value={brokerOperationTo} onChange={(event) => setBrokerOperationTo(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-transparent px-2 text-xs dark:border-white/[0.08]" />
                        </>}
                      </div>
                      <div className="grid gap-2 lg:grid-cols-[minmax(180px,1fr)_repeat(3,minmax(130px,auto))]">
                        <label className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 dark:border-white/[0.08]">
                          <Search size={14} className="text-zinc-400" />
                          <input value={brokerOperationSearch} onChange={(event) => setBrokerOperationSearch(event.target.value)} placeholder="Поиск операций" autoComplete="off" className="min-w-0 flex-1 bg-transparent text-xs outline-none" />
                        </label>
                        <select aria-label="Тип брокерской операции" value={brokerOperationKind} onChange={(event) => setBrokerOperationKind(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все типы</option><option value="income">Поступление</option><option value="expense">Списание</option><option value="transfer">Без суммы</option></select>
                        <select aria-label="Счёт брокерской операции" value={brokerOperationAccount} onChange={(event) => setBrokerOperationAccount(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все счета</option>{[...new Map(brokerOperations.map((operation) => [operation.account_id, operation.account_name])).entries()].map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
                        <select aria-label="Инструмент брокерской операции" value={brokerOperationInstrument} onChange={(event) => setBrokerOperationInstrument(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все инструменты</option>{brokerOperationInstruments.map((instrument) => <option key={instrument} value={instrument}>{instrument}</option>)}</select>
                      </div>
                    </div>
                    <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                      {paginatedBrokerOperations.map((operation) => (
                        <div key={`${operation.account_id}-${operation.id}`} className="flex items-center gap-3 py-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium">{operation.description}</p>
                            <p className="mt-0.5 truncate text-xs text-zinc-500">
                              {new Date(operation.date).toLocaleString("ru-RU", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                              {" · "}{operation.account_name}
                              {operation.instrument_id ? ` · ${operation.instrument_id}` : ""}
                            </p>
                          </div>
                          <span className={`shrink-0 text-sm font-semibold ${operation.amount > 0 ? "text-emerald-500" : operation.amount < 0 ? "text-rose-500" : "text-zinc-500"}`}>
                            {visibleMoneySign(operation.amount > 0 ? "+" : operation.amount < 0 ? "−" : "")}{formatMoney(Math.abs(operation.amount), operation.currency)}
                          </span>
                        </div>
                      ))}
                      {filteredBrokerOperations.length === 0 && <p className="py-10 text-center text-sm text-zinc-500">{brokerOperations.length === 0 ? "Операций по брокерским счетам нет." : "Нет операций по выбранным фильтрам."}</p>}
                    </div>
                    {brokerOperationsPageCount > 1 && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4 dark:border-white/[0.06]">
                        <span className="text-xs text-zinc-500">{(currentBrokerOperationsPage - 1) * operationPageSize + 1}–{Math.min(currentBrokerOperationsPage * operationPageSize, filteredBrokerOperations.length)} из {filteredBrokerOperations.length}</span>
                        <div className="flex items-center gap-1">
                          {brokerOperationsPageWindowStart > 1 && <>
                            <button onClick={() => setBrokerOperationsPage(1)} disabled={currentBrokerOperationsPage === 1} aria-label="Первая страница" className="h-8 rounded-lg border border-zinc-200 px-2 text-xs disabled:opacity-40 dark:border-white/[0.08]">1</button>
                            {brokerOperationsPageWindowStart > 2 && <span className="px-1 text-xs text-zinc-500">…</span>}
                          </>}
                          <button onClick={() => setBrokerOperationsPage((page) => Math.max(1, page - 1))} disabled={currentBrokerOperationsPage === 1} className="h-8 rounded-lg border border-zinc-200 px-3 text-xs disabled:opacity-40 dark:border-white/[0.08]">Назад</button>
                          {brokerOperationsPageNumbers.map((page) => <button key={page} onClick={() => setBrokerOperationsPage(page)} aria-current={page === currentBrokerOperationsPage ? "page" : undefined} className={`h-8 min-w-8 rounded-lg px-2 text-xs ${page === currentBrokerOperationsPage ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>{page}</button>)}
                          {brokerOperationsPageWindowEnd < brokerOperationsPageCount && <>
                            {brokerOperationsPageWindowEnd < brokerOperationsPageCount - 1 && <span className="px-1 text-xs text-zinc-500">…</span>}
                            <button onClick={() => setBrokerOperationsPage(brokerOperationsPageCount)} disabled={currentBrokerOperationsPage === brokerOperationsPageCount} aria-label="Последняя страница" className="h-8 min-w-8 rounded-lg border border-zinc-200 px-2 text-xs disabled:opacity-40 dark:border-white/[0.08]">{brokerOperationsPageCount}</button>
                          </>}
                          <button onClick={() => setBrokerOperationsPage((page) => Math.min(brokerOperationsPageCount, page + 1))} disabled={currentBrokerOperationsPage === brokerOperationsPageCount} className="h-8 rounded-lg border border-zinc-200 px-3 text-xs disabled:opacity-40 dark:border-white/[0.08]">Далее</button>
                        </div>
                      </div>
                    )}
                  </Card>
                )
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
            <section className="space-y-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold">Аналитика</h1>
                  <p className="mt-1 text-sm text-zinc-500">{analyticsPeriodMonth === "all" ? `За весь ${analyticsYear} год` : `${analyticsMonthNames[analyticsPeriodMonth]} ${analyticsYear}`}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex h-9 items-center rounded-lg border border-zinc-200 dark:border-white/[0.08]">
                    <button type="button" aria-label="Предыдущий год" onClick={() => setAnalyticsYear((year) => year - 1)} className="grid h-8 w-9 place-items-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white"><ChevronDown size={16} className="rotate-90" /></button>
                    <span className="min-w-12 text-center text-sm font-semibold">{analyticsYear}</span>
                    <button type="button" aria-label="Следующий год" onClick={() => setAnalyticsYear((year) => year + 1)} className="grid h-8 w-9 place-items-center text-zinc-500 hover:text-zinc-900 dark:hover:text-white"><ChevronDown size={16} className="-rotate-90" /></button>
                  </div>
                  <select aria-label="Период аналитики" value={analyticsPeriodMonth} onChange={(event) => setAnalyticsPeriodMonth(event.target.value === "all" ? "all" : Number(event.target.value))} className="h-9 rounded-lg border border-zinc-200 bg-white px-3 text-sm dark:border-white/[0.08] dark:bg-[#111114]">
                    <option value="all">Весь год</option>
                    {analyticsMonthNames.map((month, index) => <option key={month} value={index}>{month[0].toLocaleUpperCase("ru-RU") + month.slice(1)}</option>)}
                  </select>
                  <label className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-xs dark:border-white/[0.08]">
                    <input type="checkbox" checked={analyticsCompare} onChange={(event) => setAnalyticsCompare(event.target.checked)} className="accent-[#10a37f]" />
                    Сравнить с прошлым периодом
                  </label>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <Card className="p-4">
                  <p className="text-xs text-zinc-500">Норма сбережений</p>
                  <p className={`mt-2 text-xl font-semibold ${analyticsSavingsRate !== null && analyticsSavingsRate < 0 ? "text-rose-500" : "text-[#10a37f]"}`}>{analyticsSavingsRate === null ? "—" : `${analyticsSavingsRate.toFixed(1)}%`}</p>
                  <p className="mt-1 text-[11px] text-zinc-500">{formatMoney(analyticsPeriodIncome - analyticsPeriodExpense)} сбережено</p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-zinc-500">Расход за период</p>
                  <p className="mt-2 text-xl font-semibold text-rose-400">{formatMoney(analyticsAverageExpense)}</p>
                  <p className="mt-1 text-[11px] text-zinc-500">в среднем {analyticsPeriodMonth === "all" ? "за активный месяц" : "в день"}</p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-zinc-500">Топ-категория</p>
                  {(() => {
                    const topCategory = expenseParentRows.reduce<(typeof expenseParentRows)[number] | null>(
                      (top, item) => item.value > (top?.value || 0) ? item : top,
                      null,
                    );
                    return topCategory ? (
                      <>
                        <p className="mt-2 truncate text-lg font-semibold" title={topCategory.name}>{topCategory.name}</p>
                        <p className="mt-1 text-[11px] text-zinc-500">{formatMoney(topCategory.value)} · {analyticsPeriodExpense ? (topCategory.value / analyticsPeriodExpense * 100).toFixed(1) : "0.0"}%</p>
                      </>
                    ) : <p className="mt-2 text-sm text-zinc-500">Нет расходов за период</p>;
                  })()}
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-zinc-500">Пик расходов</p>
                  <p className="mt-2 text-lg font-semibold">{analyticsPeakExpense?.expense ? analyticsPeriodMonth === "all" ? `${analyticsPeakExpense.label} ${analyticsYear}` : `${analyticsPeakExpense.label} ${analyticsMonthNames[analyticsPeriodMonth]}` : "—"}</p>
                  <p className="mt-1 text-[11px] text-zinc-500">{analyticsPeakExpense?.expense ? formatMoney(analyticsPeakExpense.expense) : "Нет расходов за период"}</p>
                </Card>
              </div>

              <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                <Card className="min-h-[380px]">
                  <CardHeader title="Денежный поток" subtitle={`${analyticsPeriodMonth === "all" ? "По месяцам" : "По дням"} · доходы, расходы и инвестиции`} />
                  <div className="mt-4 h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={analyticsTimeline} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="rgba(113,113,122,.12)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: "#71717a", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: "#71717a", fontSize: 10 }} axisLine={false} tickLine={false} tickFormatter={(value) => formatMoney(Number(value)).replace(",00 ₽", " ₽")} />
                        <Tooltip cursor={{ fill: "rgba(113,113,122,.06)" }} content={({ active, payload, label }: any) => {
                          if (!active || !payload?.length) return null;
                          const item = payload[0].payload;
                          const total = item.income + item.expense + item.investment;
                          const previousTotal = item.previousIncome + item.previousExpense + item.previousInvestment;
                          const rows = [
                            ["Доходы", item.income, "#10b981", item.previousIncome],
                            ["Расходы", item.expense, "#fb7185", item.previousExpense],
                            ["Инвестиции", item.investment, "#3b82f6", item.previousInvestment],
                          ] as const;
                          return <div className="rounded-lg border border-white/[0.09] bg-[#18181b] px-3 py-2 text-xs text-zinc-100 shadow-xl">
                            <p className="mb-1 font-semibold">{label}</p>
                            {rows.map(([name, value, color, previousValue]) => (
                              <div key={name}>
                                <p className="flex items-center gap-2">
                                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                                  <span>{name}: {formatMoney(value)} · {total ? (value / total * 100).toFixed(1) : "0.0"}%</span>
                                </p>
                                {analyticsCompare && <p className="ml-4 text-zinc-400">
                                  Прошлый период: {formatMoney(previousValue)} · {previousTotal ? (previousValue / previousTotal * 100).toFixed(1) : "0.0"}%
                                </p>}
                              </div>
                            ))}
                          </div>;
                        }} />
                        <Bar dataKey="income" name="Доходы" fill="#10b981" radius={[4, 4, 0, 0]} />
                        <Bar dataKey="expense" name="Расходы" fill="#fb7185" radius={[4, 4, 0, 0]} onClick={(data: any) => {
                          const step = data?.payload || data;
                          if (step?.startDate) openAnalyticsOperations({
                            label: `${step.label} ${analyticsPeriodMonth === "all" ? analyticsYear : analyticsMonthNames[analyticsPeriodMonth]}`,
                            startDate: step.startDate,
                            endDate: step.endDate,
                            categoryNames: expenseCategories.map((category) => category.name),
                          });
                        }} />
                        <Bar dataKey="investment" name="Инвестиции" fill="#3b82f6" radius={[4, 4, 0, 0]} onClick={(data: any) => {
                          const step = data?.payload || data;
                          if (step?.startDate) openAnalyticsOperations({
                            label: `${step.label} · инвестиции`,
                            startDate: step.startDate,
                            endDate: step.endDate,
                            categoryNames: investmentCategories.map((category) => category.name),
                          });
                        }} />
                        {analyticsCompare && <Line dataKey="previousIncome" name="Доходы · прошлый период" stroke="#6ee7b7" strokeDasharray="5 4" dot={false} />}
                        {analyticsCompare && <Line dataKey="previousExpense" name="Расходы · прошлый период" stroke="#fda4af" strokeDasharray="5 4" dot={false} />}
                        {analyticsCompare && <Line dataKey="previousInvestment" name="Инвестиции · прошлый период" stroke="#93c5fd" strokeDasharray="5 4" dot={false} />}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="min-h-[380px]">
                  <CardHeader title="Обязательные и необязательные расходы" subtitle="Обязательность настраивается в бюджете · нажмите столбец для списка операций" />
                  <div className="mt-4 h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={analyticsTimeline} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="rgba(113,113,122,.12)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: "#71717a", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: "#71717a", fontSize: 10 }} axisLine={false} tickLine={false} />
                        <Tooltip content={({ active, payload, label }: any) => {
                          if (!active || !payload?.length) return null;
                          const item = payload[0].payload;
                          const total = item.mandatory + item.optional;
                          const mandatoryPercent = total ? item.mandatory / total * 100 : 0;
                          return <div className="rounded-lg border border-white/[0.09] bg-[#18181b] px-3 py-2 text-xs text-zinc-100 shadow-xl">
                            <p className="mb-1 font-semibold">{label}</p>
                            <p>Обязательные: {formatMoney(item.mandatory)} · {mandatoryPercent.toFixed(1)}%</p>
                            <p>Необязательные: {formatMoney(item.optional)} · {(100 - mandatoryPercent).toFixed(1)}%</p>
                            <p className="mt-1 font-medium">Всего: {formatMoney(total)}</p>
                          </div>;
                        }} />
                        <Bar dataKey="mandatory" name="Обязательные" stackId="expenses" fill="#10a37f" onClick={(data: any) => {
                          const step = data?.payload || data;
                          if (step?.startDate) openAnalyticsOperations({
                            label: `${step.label} · обязательные`,
                            startDate: step.startDate,
                            endDate: step.endDate,
                            categoryNames: expenseCategories.map((category) => category.name),
                            expenseClass: "mandatory",
                          });
                        }} />
                        <Bar dataKey="optional" name="Необязательные" stackId="expenses" fill="#fb7185" radius={[4, 4, 0, 0]} onClick={(data: any) => {
                          const step = data?.payload || data;
                          if (step?.startDate) openAnalyticsOperations({
                            label: `${step.label} · необязательные`,
                            startDate: step.startDate,
                            endDate: step.endDate,
                            categoryNames: expenseCategories.map((category) => category.name),
                            expenseClass: "optional",
                          });
                        }} />
                        {analyticsCompare && <Line dataKey="previousMandatory" name="Обязательные · прошлый период" stroke="#6ee7b7" strokeDasharray="5 4" dot={false} />}
                        {analyticsCompare && <Line dataKey="previousOptional" name="Необязательные · прошлый период" stroke="#fda4af" strokeDasharray="5 4" dot={false} />}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="min-h-[380px] xl:col-start-1 xl:row-start-3">
                  <div className="flex items-start justify-between gap-3">
                    <CardHeader title="Динамика доходов по источникам" subtitle={incomeSourceCategoryId === "all" ? "Все учитываемые источники" : incomeSourceCategories.find((category) => category.id === incomeSourceCategoryId)?.name || "Источник"} />
                    <select value={incomeSourceCategoryId} onChange={(event) => setIncomeSourceCategoryId(event.target.value === "all" ? "all" : Number(event.target.value))} className="h-9 max-w-[180px] rounded-lg border border-zinc-200 bg-transparent px-2 text-xs dark:border-white/[0.09]">
                      <option value="all">Все доходы</option>
                      {incomeSourceCategories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                    </select>
                  </div>
                  <div className="mt-4 h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={incomeSourceTimeline.map((item) => ({ ...item, average: incomeSourceAverage }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <CartesianGrid stroke="rgba(113,113,122,.12)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: "#71717a", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: "#71717a", fontSize: 10 }} axisLine={false} tickLine={false} />
                        <Tooltip content={({ active, payload, label }: any) => {
                          if (!active || !payload?.length) return null;
                          const item = payload[0].payload;
                          const percent = incomeSourceTotal ? item.value / incomeSourceTotal * 100 : 0;
                          const previousPercent = incomeSourcePreviousTotal ? item.previousValue / incomeSourcePreviousTotal * 100 : 0;
                          return <div className="rounded-lg border border-white/[0.09] bg-[#18181b] px-3 py-2 text-xs text-zinc-100 shadow-xl">
                            <p className="font-semibold">{label}</p>
                            <p className="mt-1">Поступления: {formatMoney(item.value)} · {percent.toFixed(1)}% периода</p>
                            <p className="text-zinc-400">Среднее: {formatMoney(item.average)}</p>
                            {analyticsCompare && <p className="mt-1 text-zinc-400">Прошлый период: {formatMoney(item.previousValue)} · {previousPercent.toFixed(1)}%</p>}
                          </div>;
                        }} />
                        <Bar dataKey="value" name="Поступления" fill="#10b981" radius={[4, 4, 0, 0]} />
                        <Line dataKey="average" name="Среднее" type="monotone" stroke="#a1a1aa" strokeDasharray="5 5" dot={false} />
                        {analyticsCompare && <Line dataKey="previousValue" name="Прошлый период" type="monotone" stroke="#6ee7b7" strokeDasharray="5 4" dot={false} />}
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                </Card>

                <Card className="min-h-[380px] xl:col-span-2 xl:row-start-2">
                  <CardHeader title="Структура расходов по категориям" subtitle="Основные категории из справочника · выберите категорию для детализации" />
                  <div className="mt-3 grid min-h-[300px] grid-cols-1 gap-3 md:grid-cols-2">
                    <div className="h-[300px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={expenseParentRows} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
                          <XAxis type="number" hide />
                          <YAxis type="category" dataKey="name" width={82} tick={{ fill: "#71717a", fontSize: 10 }} axisLine={false} tickLine={false} />
                          <Tooltip
                            content={({ active, payload }: any) => {
                              if (!active || !payload?.length) return null;
                              const item = payload[0].payload as { name: string; value: number; previousValue: number };
                              const percent = expenseParentTotal ? item.value / expenseParentTotal * 100 : 0;
                              return (
                                <div className="rounded-lg border border-white/[0.09] bg-[#18181b] px-3 py-2 text-xs text-zinc-100 shadow-xl">
                                  <p className="font-semibold">{item.name}</p>
                                  <p className="mt-1">{formatMoney(item.value)} · {percent.toFixed(1)}%</p>
                                  {analyticsCompare && <p className="mt-1 text-zinc-400">Прошлый период: {formatMoney(item.previousValue)} · {expenseParentPreviousTotal ? (item.previousValue / expenseParentPreviousTotal * 100).toFixed(1) : "0.0"}%</p>}
                                </div>
                              );
                            }}
                          />
                          <Bar dataKey="value" name="Расходы" radius={[0, 4, 4, 0]} onClick={(data: any) => {
                            const item = data?.payload || data;
                            if (!item?.id) return;
                            setSelectedExpenseParentId(Number(item.id));
                            setAnalyticsTrendCategoryId(null);
                          }}>
                            {expenseParentRows.map((item) => <Cell key={item.id} fill={selectedExpenseParent?.id === item.id ? "#10a37f" : (item.color || "#71717a")} />)}
                          </Bar>
                          {analyticsCompare && <Bar dataKey="previousValue" name="Прошлый период" fill="#fda4af" radius={[0, 4, 4, 0]} />}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="h-[300px] border-l border-zinc-100 pl-3 dark:border-white/[0.06]">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <p className="truncate text-xs font-semibold">{analyticsDetailView === "subcategories" ? selectedExpenseParent?.name || "Подкатегории" : `Динамика · ${selectedAnalyticsTrendCategory?.name || "категория"}`}</p>
                        <div className="flex h-7 shrink-0 items-center rounded-md border border-zinc-200 p-0.5 text-[9px] dark:border-white/[0.08]">
                          <button type="button" aria-pressed={analyticsDetailView === "subcategories"} onClick={() => setAnalyticsDetailView("subcategories")} className={`h-6 rounded px-1.5 ${analyticsDetailView === "subcategories" ? "bg-[#10a37f]/10 font-semibold text-[#10a37f]" : "text-zinc-500"}`}>Подкатегории</button>
                          <button type="button" aria-pressed={analyticsDetailView === "trend"} onClick={() => setAnalyticsDetailView("trend")} className={`h-6 rounded px-1.5 ${analyticsDetailView === "trend" ? "bg-[#10a37f]/10 font-semibold text-[#10a37f]" : "text-zinc-500"}`}>Динамика</button>
                        </div>
                      </div>
                      {analyticsDetailView === "trend" && (
                        <select aria-label="Категория для динамики" value={selectedAnalyticsTrendCategory?.id ?? ""} onChange={(event) => setAnalyticsTrendCategoryId(event.target.value ? Number(event.target.value) : null)} className="mb-2 h-7 max-w-full rounded-lg border border-zinc-200 bg-white px-2 text-[10px] dark:border-white/[0.08] dark:bg-[#111114]">
                          {selectedExpenseParent && expenseCategoryTreeFor(selectedExpenseParent).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                        </select>
                      )}
                      <div className="h-[250px]">
                        {analyticsDetailView === "subcategories" ? (
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={expenseSubcategoryRows} layout="vertical" margin={{ top: 4, right: 12, left: 4, bottom: 4 }}>
                              <XAxis type="number" hide />
                              <YAxis type="category" dataKey="name" width={82} tick={{ fill: "#71717a", fontSize: 10 }} axisLine={false} tickLine={false} />
                              <Tooltip content={({ active, payload }: any) => {
                                if (!active || !payload?.length) return null;
                                const item = payload[0].payload as { name: string; value: number; previousValue: number };
                                const percent = expenseSubcategoryTotal ? item.value / expenseSubcategoryTotal * 100 : 0;
                                return <div className="rounded-lg border border-white/[0.09] bg-[#18181b] px-3 py-2 text-xs text-zinc-100 shadow-xl">
                                  <p className="font-semibold">{item.name}</p>
                                  <p className="mt-1">{formatMoney(item.value)} · {percent.toFixed(1)}% категории</p>
                                  {analyticsCompare && <p className="mt-1 text-zinc-400">Прошлый период: {formatMoney(item.previousValue)}</p>}
                                </div>;
                              }} />
                              <Bar dataKey="value" name="Расходы" fill="#fb7185" radius={[0, 4, 4, 0]} onClick={(data: any) => {
                                const item = data?.payload || data;
                                if (item?.name) {
                                  const firstDay = analyticsPeriodMonth === "all" ? `${analyticsYear}-01-01` : dateKey(new Date(analyticsYear, analyticsPeriodMonth, 1));
                                  const lastDay = analyticsPeriodMonth === "all" ? `${analyticsYear}-12-31` : dateKey(new Date(analyticsYear, analyticsPeriodMonth + 1, 0));
                                  openAnalyticsOperations({ label: item.name, startDate: firstDay, endDate: lastDay, categoryNames: [item.name] });
                                }
                              }}>
                                {expenseSubcategoryRows.map((item) => <Cell key={item.id} fill={item.color || "#fb7185"} />)}
                              </Bar>
                              {analyticsCompare && <Bar dataKey="previousValue" name="Прошлый период" fill="#fda4af" radius={[0, 4, 4, 0]} />}
                            </BarChart>
                          </ResponsiveContainer>
                        ) : (
                          <ResponsiveContainer width="100%" height="100%">
                            <ComposedChart data={analyticsTrendTimeline.map((step) => ({ ...step, average: analyticsTrendAverage }))} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                              <CartesianGrid stroke="rgba(113,113,122,.12)" vertical={false} />
                              <XAxis dataKey="label" tick={{ fill: "#71717a", fontSize: 9 }} axisLine={false} tickLine={false} />
                              <YAxis tick={{ fill: "#71717a", fontSize: 9 }} axisLine={false} tickLine={false} />
                              <Tooltip content={({ active, payload, label }: any) => {
                                if (!active || !payload?.length) return null;
                                const item = payload[0].payload;
                                const percent = analyticsTrendTotal ? item.value / analyticsTrendTotal * 100 : 0;
                                const previousPercent = analyticsTrendPreviousTotal ? item.previousValue / analyticsTrendPreviousTotal * 100 : 0;
                                return <div className="rounded-lg border border-white/[0.09] bg-[#18181b] px-3 py-2 text-xs text-zinc-100 shadow-xl">
                                  <p className="font-semibold">{label}</p>
                                  <p className="mt-1">Расходы: {formatMoney(item.value)} · {percent.toFixed(1)}% периода</p>
                                  <p className="text-zinc-400">Среднее: {formatMoney(analyticsTrendAverage)}</p>
                                  {analyticsCompare && <p className="mt-1 text-zinc-400">Прошлый период: {formatMoney(item.previousValue)} · {previousPercent.toFixed(1)}%</p>}
                                </div>;
                              }} />
                              <Bar dataKey="value" name="Расходы" fill="#fb7185" radius={[3, 3, 0, 0]} onClick={(data: any) => {
                                const step = data?.payload || data;
                                if (step?.startDate && selectedAnalyticsTrendCategory) openAnalyticsOperations({ label: `${selectedAnalyticsTrendCategory.name} · ${step.label}`, startDate: step.startDate, endDate: step.endDate, categoryNames: [selectedAnalyticsTrendCategory.name] });
                              }} />
                              <Line dataKey="average" name="Среднее за активный период" stroke="#a1a1aa" strokeDasharray="5 4" dot={false} />
                              {analyticsCompare && <Line dataKey="previousValue" name="Прошлый период" stroke="#fda4af" strokeDasharray="5 4" dot={false} />}
                            </ComposedChart>
                          </ResponsiveContainer>
                        )}
                      </div>
                    </div>
                  </div>
                </Card>

                <Card className="min-h-[380px] xl:col-start-2 xl:row-start-3">
                  <div className="flex items-start justify-between gap-3">
                    <CardHeader title="Рост капитала и прогресс FIRE" subtitle={analyticsPeriodMonth === "all" ? "Чистый капитал по месяцам" : "Чистый капитал по дням выбранного месяца"} />
                    <span className={`rounded-full px-3 py-1 text-sm font-semibold ${firePercent !== null && firePercent >= 100 ? "bg-emerald-500/10 text-emerald-500" : "bg-rose-500/10 text-rose-500"}`}>
                      FIRE {firePercent === null ? "—" : `${firePercent.toFixed(1)}%`}
                    </span>
                  </div>
                  <div className="mt-4 h-[300px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={analyticsCapitalHistory} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                        <defs>
                          <linearGradient id="capitalFill" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor="#10a37f" stopOpacity={0.28} />
                            <stop offset="95%" stopColor="#10a37f" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid stroke="rgba(113,113,122,.12)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: "#71717a", fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis yAxisId="capital" tick={{ fill: "#71717a", fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis yAxisId="fire" orientation="right" tick={{ fill: "#71717a", fontSize: 9 }} axisLine={false} tickLine={false} tickFormatter={(value) => `${Number(value).toFixed(0)}%`} />
                        <Tooltip formatter={(value: number | string, name: string) => name === "Прогресс FIRE" ? `${Number(value).toFixed(1)}%` : formatMoney(Number(value))} contentStyle={{ background: "#18181b", border: "1px solid rgba(255,255,255,.09)", borderRadius: 10, color: "#fafafa" }} />
                        <Area yAxisId="capital" dataKey="netCapital" name="Чистый капитал" type="monotone" stroke="#10a37f" fill="url(#capitalFill)" />
                        {analyticsCompare && <Line yAxisId="capital" dataKey="previousNetCapital" name="Капитал · прошлый период" type="monotone" stroke="#6ee7b7" strokeDasharray="5 4" dot={false} />}
                        <Line yAxisId="fire" dataKey="fireProgress" name="Прогресс FIRE" type="monotone" stroke="#2563eb" strokeWidth={2} dot={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-500">Цель FIRE: {fireTarget ? formatMoney(fireTarget) : "—"} · 25 лет расходов</p>
                </Card>

              </div>
              {analyticsOperationFilter && (
                <div className="fixed inset-0 z-[80] bg-black/40" onMouseDown={(event) => event.target === event.currentTarget && setAnalyticsOperationFilter(null)}>
                  <aside role="dialog" aria-modal="true" aria-label={`Операции: ${analyticsOperationFilter.label}`} className="absolute right-0 top-0 flex h-full w-full max-w-md flex-col border-l border-zinc-200 bg-white shadow-2xl dark:border-white/[0.08] dark:bg-[#111114]">
                    <div className="flex items-start justify-between gap-3 border-b border-zinc-200 p-5 dark:border-white/[0.07]">
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">{analyticsOperationFilter.label}</h2>
                        <p className="mt-1 text-sm text-zinc-500">{analyticsOperationFilter.startDate === analyticsOperationFilter.endDate ? formatShortDate(analyticsOperationFilter.startDate) : `${formatShortDate(analyticsOperationFilter.startDate)} — ${formatShortDate(analyticsOperationFilter.endDate)}`}</p>
                      </div>
                      <button type="button" onClick={() => setAnalyticsOperationFilter(null)} aria-label="Закрыть список операций" className="rounded-lg p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-white/[0.06]"><X size={18} /></button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-5">
                      {analyticsOperationTransactions.length ? (
                        <ul className="divide-y divide-zinc-100 dark:divide-white/[0.05]">
                          {analyticsOperationTransactions.map((transaction) => (
                            <li key={transaction.id} className="flex items-center justify-between gap-3 py-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-medium">{transaction.title}</p>
                                <p className="mt-1 text-xs text-zinc-500">{formatShortDate(transaction.date)} · {transaction.category}</p>
                              </div>
                              <span className="shrink-0 text-sm font-semibold tabular-nums text-rose-400">{formatMoney(Math.abs(transaction.amount))}</span>
                            </li>
                          ))}
                        </ul>
                      ) : <p className="py-10 text-center text-sm text-zinc-500">За выбранный период операций нет</p>}
                    </div>
                    <div className="border-t border-zinc-200 p-5 dark:border-white/[0.07]">
                      <button type="button" onClick={() => { setAnalyticsOperationFilter(null); setActiveNav("Операции"); }} className="w-full rounded-lg border border-zinc-200 px-3 py-2 text-sm font-medium hover:bg-zinc-50 dark:border-white/[0.08] dark:hover:bg-white/[0.05]">Открыть все операции</button>
                    </div>
                  </aside>
                </div>
              )}
            </section>
          )}

          {activeNav === "Обзор" && (
            <section className="space-y-5">
              <div>
                <h1 className="text-2xl font-semibold">Финансовый обзор</h1>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
                <MetricCard
                  label="Чистый капитал"
                  helpText={"Все учитываемые активы и инвестиции.\nВычитаются долги и обязательства."}
                  value={overviewMoney(overviewData.netWorth)}
                  detailTone={overviewData.previousChange >= 0 ? "positive" : "negative"}
                  detailValue={`${overviewData.previousChange >= 0 ? "+" : ""}${overviewData.previousChange.toFixed(1)}%`}
                  detailText="к прошлому месяцу"
                  detailRows={[
                    { label: "Активы", value: overviewMoney(overviewData.totalAssets) },
                    { label: "Долги", value: overviewMoney(overviewData.liabilities) },
                  ]}
                  icon={<WalletCards size={18} />}
                  className="min-h-[190px]"
                  tone={overviewData.netWorth >= 0 ? "positive" : "negative"}
                  labelClassName="text-sm font-semibold text-[#202226] dark:text-zinc-50"
                />
                <div className="flex min-h-[190px] flex-col rounded-[18px] border border-[#eaecf0] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,.02)] dark:border-white/[0.07] dark:bg-[#111114]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#202226] dark:text-zinc-50">Ликвидные средства</span>
                      <HelpTooltip label="Ликвидные средства" text={"Ликвидные счета и их сумма вместе\nс инвестиционным портфелем."} />
                    </div>
                    <WalletCards size={18} className="shrink-0 text-[#10a37f]" />
                  </div>
                  <div className="mt-3 space-y-2">
                    <div>
                      <p className="text-xs text-zinc-500">Без инвестиций</p>
                      <p className="whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight text-[#202226] dark:text-zinc-50">{overviewMoney(overviewData.liquidFunds)}</p>
                    </div>
                    <div className="border-t border-zinc-100 pt-2 dark:border-white/[0.06]">
                      <p className="text-xs text-zinc-500">С инвестициями</p>
                      <p className="whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight text-[#202226] dark:text-zinc-50">{overviewMoney(overviewData.liquidAndInvestments)}</p>
                    </div>
                    <div className="border-t border-zinc-100 pt-2 dark:border-white/[0.06]">
                      <div className="flex items-center gap-1">
                        <p className="text-xs text-zinc-500">Денежный поток</p>
                        <HelpTooltip label="Денежный поток" text={`Доходы минус расходы.\nПериод: ${overviewData.selectedPeriodLabel}.`} />
                      </div>
                      <p className={`whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight ${overviewData.cashFlow >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{`${visibleMoneySign(overviewData.cashFlow > 0 ? "+" : "")}${overviewMoney(overviewData.cashFlow)}`}</p>
                    </div>
                  </div>
                </div>
                <Card className="min-h-[190px]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#202226] dark:text-zinc-50">За календарный год</span>
                      <HelpTooltip label="За календарный год" text={`Доходы, расходы и разница между ними.\nС 1 января ${today.getFullYear()} года по текущую дату.`} />
                    </div>
                    <ArrowLeftRight size={18} className={overviewData.annualNet > 0 ? "text-emerald-500" : overviewData.annualNet < 0 ? "text-rose-500" : "text-zinc-400"} />
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <div><p className="text-xs text-zinc-500">Доход</p><p className="whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight text-[#202226] dark:text-zinc-50">{overviewMoney(overviewData.annualIncome)}</p></div>
                    <div><p className="text-xs text-zinc-500">Расход</p><p className="whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight text-[#202226] dark:text-zinc-50">{overviewMoney(overviewData.annualExpense)}</p></div>
                    <div><p className="text-xs text-zinc-500">Сальдо</p><p className={`whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight ${overviewData.annualNet >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{visibleMoneySign(overviewData.annualNet > 0 ? "+" : "")}{overviewMoney(overviewData.annualNet)}</p></div>
                  </div>
                </Card>
                <div className="min-h-[190px] rounded-[18px] border border-[#eaecf0] bg-white p-4 shadow-[0_1px_2px_rgba(16,24,40,.02)] dark:border-white/[0.07] dark:bg-[#111114]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#202226] dark:text-zinc-50">Финансовая устойчивость</span>
                      <HelpTooltip label="Финансовая устойчивость" text={`Норма сбережений: доля дохода, оставшаяся после расходов за текущий календарный месяц.\nИндекс подушки: на сколько месяцев хватит ликвидных средств при среднемесячных расходах за 6 полных месяцев.\nFIRE: чистый капитал ÷ (среднемесячные расходы за последние 12 месяцев × 300) × 100%.`} />
                    </div>
                    <TrendingUp size={18} className="shrink-0 text-[#10a37f]" />
                  </div>
                  <div className="mt-3 space-y-1.5">
                    <div className="min-w-0">
                      <p className="text-xs text-zinc-500">FIRE</p>
                      <p className={`text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight ${overviewData.firePercent === null ? "break-words leading-5 text-zinc-400" : `whitespace-nowrap ${overviewData.firePercent >= 100 ? "text-emerald-500" : "text-rose-500"}`}`}>{overviewData.firePercent === null ? "Недостаточно данных" : `${overviewData.firePercent.toFixed(1)}%`}</p>
                    </div>
                    <div className="min-w-0 border-t border-zinc-100 pt-1.5 dark:border-white/[0.06]">
                      <p className="text-xs text-zinc-500">Сбережения за месяц</p>
                      <p className={`whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight ${overviewData.savingsRate >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{overviewData.savingsRate.toFixed(1)}%</p>
                    </div>
                    <div className="min-w-0 border-t border-zinc-100 pt-1.5 dark:border-white/[0.06]">
                      <p className="text-xs text-zinc-500">Подушка</p>
                      <p className={`text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight ${overviewData.runway === null ? "break-words leading-5 text-zinc-400" : "whitespace-nowrap text-emerald-500"}`}>{overviewData.runway === null ? "Недостаточно данных" : `${overviewData.runway.toFixed(1)} мес.`}</p>
                    </div>
                  </div>
                </div>
                <MetricCard
                  label="Инвестиционный портфель"
                  helpText={"Текущая оценка инвестиционных активов.\nP&L показывает ожидаемую доходность."}
                  value={overviewMoney(overviewData.investmentValue)}
                  detailRows={[{
                    label: "P&L",
                    value: brokerPortfolio
                      ? `${visibleMoneySign(brokerPortfolio.total_yield_rub >= 0 ? "+" : "")}${overviewMoney(brokerPortfolio.total_yield_rub)}`
                      : `${visibleMoneySign(summary.portfolio_profit >= 0 ? "+" : "")}${overviewMoney(summary.portfolio_profit)}`,
                    tone: (brokerPortfolio?.total_yield_rub ?? summary.portfolio_profit) >= 0 ? "positive" : "negative",
                  }]}
                  icon={<BarChart3 size={18} />}
                  positive
                  className="min-h-[190px]"
                  labelClassName="text-sm font-semibold text-[#202226] dark:text-zinc-50"
                />
              </div>

              {activeGoals.length > 0 && (
                <Card>
                  <div className="flex items-center justify-between gap-3">
                    <CardHeader title="Главные цели" subtitle={`${activeGoals.length} активных · накопления обновляются автоматически`} />
                    <button type="button" onClick={() => setActiveNav("Цели")} className="text-xs font-medium text-[#10a37f]">Все цели</button>
                  </div>
                  <div className="mt-4 grid gap-3 md:grid-cols-3">
                    {activeGoals.slice(0, 3).map((goal) => {
                      const progress = goalProgress(goal);
                      const percent = goal.target > 0 ? Math.min(100, progress / goal.target * 100) : 0;
                      const status = goalStatus(goal);
                      return (
                        <button
                          type="button"
                          key={goal.id}
                          onClick={() => { setSelectedGoal(goal); setGoalQuickError(""); setGoalQuickAmount(""); setGoalQuickComment(""); }}
                          className="rounded-xl border border-zinc-100 p-3 text-left transition hover:border-[#10a37f]/30 hover:bg-[#10a37f]/[0.03] dark:border-white/[0.06]"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold">{goal.name}</span>
                            <span className="text-xs font-semibold" style={{ color: goal.color }}>{Math.round(percent)}%</span>
                          </div>
                          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.08]">
                            <div className="h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: goal.color }} />
                          </div>
                          <p className="mt-2 text-xs text-zinc-500">{formatMoney(progress, goal.currency)} / {formatMoney(goal.target, goal.currency)}</p>
                          {status.monthly !== null && <p className="mt-1 text-[11px] text-zinc-400">{status.label} · {formatMoney(status.monthly, goal.currency)}/мес</p>}
                        </button>
                      );
                    })}
                  </div>
                </Card>
              )}

              <div className="grid gap-4 xl:grid-cols-2">
                <Card>
                  <div className="flex items-start justify-between">
                    <CardHeader title="Доходы и расходы" subtitle={`Последние 12 месяцев · ${overviewData.monthlyRangeLabel}`} helpText={"Сравнение доходов и расходов по месяцам.\nПоказаны последние 12 месяцев, включая текущий.\nЛинии тренда рассчитываются по месяцам с операциями и появляются после 3 таких месяцев."} />
                    <button onClick={() => setActiveNav("Аналитика")} className="text-xs font-medium text-[#10a37f]">Аналитика</button>
                  </div>
                  <div className="mt-3 h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={overviewData.monthly} barGap={3} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
                        <CartesianGrid vertical={false} stroke="rgba(127,127,127,.12)" />
                        <XAxis dataKey="label" axisLine={false} tickLine={false} interval={0} tick={{ fill: "#9ca3af", fontSize: 11 }} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 11 }} tickFormatter={(value) => overviewAxisValue(Number(value))} />
                        <Tooltip content={<FinanceChartTooltip dark={dark} money={overviewMoney} />} cursor={{ fill: "rgba(127,127,127,.05)" }} />
                        <Bar dataKey="income" name="Доходы" fill="#10a37f" radius={[4, 4, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="expense" name="Расходы" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={24} />
                        <Line dataKey="incomeTrend" name="Тренд доходов" type="linear" stroke="#10a37f" strokeDasharray="5 4" strokeWidth={2} dot={false} activeDot={false} connectNulls={false} />
                        <Line dataKey="expenseTrend" name="Тренд расходов" type="linear" stroke="#f43f5e" strokeDasharray="5 4" strokeWidth={2} dot={false} activeDot={false} connectNulls={false} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[10px] text-zinc-500">
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-[#10a37f]" />Доходы</span>
                    <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-rose-500" />Расходы</span>
                    {overviewData.monthly.some((month) => month.incomeTrend !== null || month.expenseTrend !== null)
                      ? <span className="flex items-center gap-1.5"><span className="w-4 border-t border-dashed border-zinc-500" />Линии тренда</span>
                      : <span>Тренд появится после 3 месяцев с операциями</span>}
                  </div>
                </Card>

                <Card>
                  <div className="flex items-start justify-between">
                    <CardHeader title="Динамика чистого капитала" subtitle="Оценка за последние 6 месяцев" helpText={"Изменение чистого капитала по месяцам.\nОценка учитывает текущие балансы и денежные операции."} />
                    <div className="text-right">
                      <p className={`text-sm font-semibold ${overviewData.previousChange >= 0 ? "text-emerald-500" : "text-rose-500"}`}>
                        {overviewData.previousChange >= 0 ? "+" : ""}{overviewData.previousChange.toFixed(1)}%
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-400">за месяц</p>
                    </div>
                  </div>
                  <div className="mt-3 h-[230px]">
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
                        <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 11 }} tickFormatter={(value) => overviewAxisValue(Number(value))} />
                        <Tooltip content={<FinanceChartTooltip dark={dark} money={overviewMoney} />} />
                        <Area type="monotone" dataKey="value" name="Чистый капитал" stroke={overviewData.netWorth < 0 ? "#f43f5e" : "#10a37f"} strokeWidth={2.5} fill="url(#netWorthGradient)" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              </div>

              <div className="grid gap-4 xl:grid-cols-3">
                <Card className="order-2 flex flex-col">
                  <div className="flex items-start justify-between">
                    <CardHeader title="Расходы по категориям" subtitle={`Топ-5 за ${currentMonthLabel}`} helpText={"Пять категорий с наибольшими расходами за текущий месяц.\nНажмите на столбец, чтобы открыть операции по категории."} />
                    <button onClick={() => setActiveNav("Операции")} className="text-xs font-medium text-[#10a37f]">Операции →</button>
                  </div>
                  <div className="mt-1 min-h-[252px] flex-1">
                    {overviewData.expenseCategories.length > 0 ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={overviewData.expenseCategories} layout="vertical" margin={{ top: 8, right: 8, bottom: 0, left: 4 }} barCategoryGap={12}>
                          <CartesianGrid vertical={false} stroke="rgba(127,127,127,.12)" />
                          <XAxis type="number" axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 10 }} tickFormatter={(value) => overviewAxisValue(Number(value))} />
                          <YAxis type="category" dataKey="name" width={104} axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 10 }} tickFormatter={(value) => String(value).length > 15 ? `${String(value).slice(0, 14)}…` : String(value)} />
                          <Tooltip content={<FinanceChartTooltip dark={dark} money={overviewMoney} />} cursor={{ fill: "rgba(127,127,127,.05)" }} />
                          <Bar dataKey="value" name="Расходы" fill="#f43f5e" radius={[0, 4, 4, 0]} maxBarSize={30} className="cursor-pointer" onClick={(entry) => openExpenseCategory(String(entry?.name || ""))} />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <div className="grid h-full place-items-center text-sm text-zinc-400">Нет расходов за этот месяц</div>
                    )}
                  </div>
                </Card>

                <Card className="order-1">
                  <div className="flex items-start justify-between">
                    <CardHeader title="Последние операции" subtitle="7 последних операций" />
                    <button onClick={() => setActiveNav("Операции")} className="shrink-0 text-xs font-medium text-[#10a37f]">Все операции →</button>
                  </div>
                  <div className="mt-2 divide-y divide-zinc-100 dark:divide-white/[0.06]">
                    {overviewData.recentTransactions.map((transaction) => {
                      const isIncome = transaction.kind === "income";
                      const isExpense = transaction.kind === "expense";
                      const amountTone = isIncome ? "text-emerald-500" : isExpense ? "text-rose-500" : "text-zinc-500";
                      return <div key={transaction.id} className="flex items-center gap-3 py-2.5">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-medium">{transaction.category || "Без категории"}</p>
                          <p className="mt-0.5 truncate text-[10px] text-zinc-500">
                            {new Date(transaction.date).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}
                            {" · "}{accountNameById.get(transaction.account_id || -1) || "Без счёта"}
                          </p>
                        </div>
                        <span className={`shrink-0 text-xs font-semibold ${amountTone}`}>
                          {visibleMoneySign(isIncome ? "+" : isExpense || transaction.amount < 0 ? "−" : "+")}{overviewMoney(Math.abs(transaction.amount))}
                        </span>
                      </div>;
                    })}
                    {overviewData.recentTransactions.length === 0 && <p className="py-8 text-center text-xs text-zinc-500">Нет операций</p>}
                  </div>
                </Card>

                <Card className="order-3">
                  <div className="flex items-start justify-between gap-2">
                    <CardHeader title="Последние операции по портфелю" subtitle="До 7 последних · за 30 дней" />
                    <button onClick={() => { setInvestmentPage("portfolio"); setActiveNav("Инвестиции"); }} className="shrink-0 text-xs font-medium text-[#10a37f]">Портфель →</button>
                  </div>
                  <div className="mt-2 divide-y divide-zinc-100 dark:divide-white/[0.06]">
                    {!brokerConfigured ? (
                      <p className="py-8 text-center text-xs text-zinc-500">Подключите T-Invest, чтобы видеть операции.</p>
                    ) : brokerPortfolioLoading && !brokerPortfolio ? (
                      <p className="py-8 text-center text-xs text-zinc-500">Загружаем операции…</p>
                    ) : brokerPortfolioError ? (
                      <p role="status" className="py-8 text-center text-xs text-rose-500">{brokerPortfolioError}</p>
                    ) : brokerPortfolio && !Array.isArray(brokerPortfolio.recent_operations) ? (
                      <p role="status" className="py-8 text-center text-xs text-zinc-500">История операций не загружена. Обновите API и повторите запрос.</p>
                    ) : brokerPortfolio?.recent_operations?.length ? (
                      brokerPortfolio.recent_operations.map((operation) => (
                        <div key={operation.id} className="flex items-center gap-3 py-2.5">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-medium">{operation.description}</p>
                            <p className="mt-0.5 truncate text-[10px] text-zinc-500">
                              {new Date(operation.date).toLocaleDateString("ru-RU", { day: "numeric", month: "short" })}
                              {" · "}{operation.account_name}
                              {operation.instrument_id ? ` · ${operation.instrument_id}` : ""}
                            </p>
                          </div>
                          <span className={`shrink-0 text-xs font-semibold ${operation.amount >= 0 ? "text-emerald-500" : "text-rose-500"}`}>
                            {visibleMoneySign(operation.amount > 0 ? "+" : "")}{formatMoney(operation.amount, operation.currency)}
                          </span>
                        </div>
                      ))
                    ) : (
                      <p className="py-8 text-center text-xs text-zinc-500">Нет операций за последние 30 дней.</p>
                    )}
                  </div>
                </Card>
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <CardHeader
                      title="Бюджет"
                      subtitle={`Потрачено ${overviewMoney(overviewData.paceActual)} из ${overviewMoney(overviewData.periodBudget)}${overviewData.paceOverBudget ? ` (+${overviewMoney(overviewData.paceActual - overviewData.periodBudget)} сверх лимита)` : ""}`}
                      helpText={"Сопоставление фактических расходов\nс равномерным расходованием бюджета.\nПунктирная линия показывает план."}
                    />
                    <label className="text-[10px] text-zinc-500">Месячный лимит, ₽
                      <input
                        aria-label="Месячный лимит расходов в рублях"
                        type="number"
                        min="0"
                        step="1000"
                        value={privacyMode ? "" : currentYearMonthlyBudgetPlan > 0 ? String(currentYearMonthlyBudgetPlan) : monthlyBudgetInput}
                        placeholder={privacyMode ? "••••" : "Среднее за 6 месяцев"}
                        readOnly={currentYearMonthlyBudgetPlan > 0}
                        title={currentYearMonthlyBudgetPlan > 0 ? "Лимит рассчитывается из месячного плана расходов на странице «Бюджет»" : undefined}
                        disabled={privacyMode}
                        onChange={(event) => updateMonthlyBudget(event.target.value)}
                        className="mt-1 h-8 w-36 rounded-lg border border-zinc-200 bg-white px-2 text-xs text-zinc-900 outline-none focus:border-[#10a37f] disabled:opacity-70 dark:border-white/[0.08] dark:bg-[#18181b] dark:text-zinc-100"
                      />
                    </label>
                  </div>
                  <div className="mt-3 h-[220px]">
                    {currentYearMonthlyBudgetPlan > 0 || monthlyBudget !== null || overviewData.averageMonthlyExpense > 0 ? <ResponsiveContainer width="100%" height="100%">
                      <ComposedChart data={overviewData.pace} margin={{ top: 6, right: 8, bottom: 0, left: -14 }}>
                        <defs>
                          <linearGradient id="spendingPaceGradient" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="5%" stopColor={overviewData.paceAbovePlan ? "#f43f5e" : "#10a37f"} stopOpacity={0.28} />
                            <stop offset="95%" stopColor={overviewData.paceAbovePlan ? "#f43f5e" : "#10a37f"} stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid vertical={false} stroke="rgba(127,127,127,.12)" />
                        <XAxis dataKey="dayIndex" axisLine={false} tickLine={false} interval={dashboardPeriod === "year" ? 30 : 4} tickFormatter={(value) => overviewData.pace[Number(value) - 1]?.day ?? ""} tick={{ fill: "#9ca3af", fontSize: 10 }} />
                        <YAxis axisLine={false} tickLine={false} domain={[0, overviewData.paceYAxisMax]} ticks={overviewData.paceYAxisTicks} tick={{ fill: "#9ca3af", fontSize: 10 }} tickFormatter={(value) => overviewAxisValue(Number(value))} />
                        <Tooltip content={<FinanceChartTooltip dark={dark} money={overviewMoney} />} />
                        <Line dataKey="ideal" name="Равномерный темп" type="linear" stroke="#71717a" strokeDasharray="5 4" strokeWidth={2} dot={false} />
                        <Area
                          dataKey="actual"
                          name="Фактические расходы"
                          type="monotone"
                          stroke={overviewData.paceAbovePlan ? "#f43f5e" : "#10a37f"}
                          strokeWidth={2.5}
                          fill="url(#spendingPaceGradient)"
                          dot={(props) => <circle cx={props.cx} cy={props.cy} r={props.payload?.isToday ? 4 : 0} fill={overviewData.paceAbovePlan ? "#f43f5e" : "#10a37f"} stroke="#fff" strokeWidth={2} />}
                          activeDot={{ r: 4 }}
                        />
                        {overviewData.paceTodayDayIndex !== null && <ReferenceLine x={overviewData.paceTodayDayIndex} stroke={overviewData.paceAbovePlan ? "#f43f5e" : "#10a37f"} strokeDasharray="4 3" strokeWidth={1.5} label={{ value: "Сегодня", fill: overviewData.paceAbovePlan ? "#f43f5e" : "#10a37f", position: "insideTopRight", fontSize: 10 }} />}
                      </ComposedChart>
                    </ResponsiveContainer> : <div className="grid h-full place-items-center text-center text-xs text-zinc-500">Введите месячный лимит или дождитесь появления данных о расходах за предыдущие 6 месяцев.</div>}
                  </div>
                  {monthlyBudgetError && <p role="status" className="mt-2 text-[10px] text-rose-500">{monthlyBudgetError}</p>}
                  <p className="mt-2 text-[10px] text-zinc-500">{currentYearMonthlyBudgetPlan > 0 ? "Лимит автоматически рассчитан из общего плана расходов на странице «Бюджет»." : monthlyBudget !== null ? "Лимит хранится в SQLite; пунктир показывает его равномерное расходование." : "Без заданного лимита пунктир использует среднемесячные расходы за 6 полных месяцев."}</p>
                </Card>

                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <CardHeader title="Календарь денежных потоков" subtitle={`${overviewData.calendarLabel} · интенсивность = расходы, квадрат = доход`} helpText={"Каждый квадрат — день выбранного периода.\nГрадиент от зелёного через жёлтый к красному показывает рост расходов.\nБелый квадрат означает поступление. Серые дни до первой операции и в будущем не учитываются.\nПропуски до двух дней считаются днями без трат автоматически. Нажмите на серый квадрат с вопросом, чтобы подтвердить более длинный пропуск."} />
                    <div className="flex items-center gap-3">
                      <label className="text-[10px] text-zinc-500">Период
                        <select
                          aria-label="Период календаря денежных потоков"
                          value={calendarSelection}
                          onChange={(event) => setCalendarSelection(event.target.value)}
                          className="mt-1 block w-40 max-w-full rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-white/[0.08] dark:bg-[#18181b]"
                        >
                          {overviewData.calendarMonthOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                          <option value="year">За календарный год {today.getFullYear()}</option>
                        </select>
                      </label>
                      <span className="shrink-0 text-[10px] text-emerald-500">Без трат: {overviewData.noSpendDays} дн.</span>
                    </div>
                  </div>
                  <p className="mt-2 text-[10px] text-zinc-500">Серый <CircleHelp className="inline h-3 w-3 align-[-2px]" /> — пропуск не подтверждён; нажмите, если расходов не было.</p>
                  {calendarConfirmationError && <p role="status" className="mt-1 text-[10px] text-rose-500">{calendarConfirmationError}</p>}
                  {overviewData.calendarIsYear ? (
                    <div className="mt-4 grid grid-cols-[22px_minmax(0,1fr)] gap-2">
                      <div className="grid grid-rows-7 content-start gap-1 text-[8px] text-zinc-500">
                        {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((day) => <span key={day} className="flex h-[7px] items-center leading-[7px]">{day}</span>)}
                      </div>
                      <div className="grid min-w-0 grid-rows-7 content-start gap-1" style={{ gridTemplateColumns: `repeat(${overviewData.calendarWeekCount}, minmax(0, 1fr))`, gridTemplateRows: "repeat(7, min-content)" }}>
                        {overviewData.calendarDays.map((day) => {
                          const dateValue = new Date(`${day.key}T00:00:00`);
                          const date = dateValue.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
                          const color = day.status === "outside"
                            ? dark ? "rgba(113,113,122,.16)" : "rgba(113,113,122,.12)"
                            : day.status === "unconfirmed"
                              ? dark ? "rgba(113,113,122,.38)" : "rgba(113,113,122,.28)"
                              : day.status === "no-spend"
                                ? "#14532d"
                                : day.expense > 0
                                  ? spendingHeatmapColor(day.expense, overviewData.maximumDailyExpense)
                                  : dark ? "rgba(255,255,255,.05)" : "rgba(24,24,27,.06)";
                          const statusText = day.status === "outside"
                            ? "вне периода учёта"
                            : day.status === "unconfirmed"
                              ? "пропуск не подтверждён"
                              : day.status === "no-spend"
                                ? "день без трат"
                                : "были расходы";
                          const confirmationHint = day.confirmationEligible
                            ? day.status === "unconfirmed"
                              ? " · нажмите, чтобы подтвердить отсутствие трат"
                              : " · нажмите, чтобы отменить подтверждение"
                            : "";
                          const title = `${date} · ${statusText} · расходы: ${overviewMoney(day.expense)}${day.income ? " · есть поступления" : ""}${confirmationHint}`;
                          return <TooltipPopup
                            key={day.key}
                            text={title}
                            className="relative z-0 block aspect-square w-full rounded-sm outline-none hover:z-20 focus:z-20 focus-visible:ring-1 focus-visible:ring-[#10a37f]"
                            tabIndex={day.confirmationEligible ? -1 : 0}
                            style={{ backgroundColor: color, gridColumn: day.week + 1, gridRow: day.weekday + 1 }}
                          >
                            {day.confirmationEligible && <button
                              type="button"
                              aria-label={`${day.status === "unconfirmed" ? "Подтвердить" : "Отменить подтверждение"} отсутствия трат за ${date}`}
                              onClick={() => toggleCalendarDayConfirmation(day.key)}
                              className="absolute inset-0 grid place-items-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-[#10a37f]"
                            >
                              {day.status === "unconfirmed"
                                ? <CircleHelp size={8} className="text-amber-300 drop-shadow" />
                                : <Check size={8} className="text-emerald-300 drop-shadow" />}
                            </button>}
                            {day.income && <span className="absolute right-0 top-0 h-1.5 w-1.5 rounded-[1px] bg-white shadow-sm" />}
                          </TooltipPopup>;
                        })}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="mt-4 grid grid-cols-7 gap-1 text-center text-[9px] text-zinc-500">
                        {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((day) => <span key={day}>{day}</span>)}
                      </div>
                      <div
                        className="mt-2 grid grid-cols-7 gap-1"
                        style={{ gridTemplateRows: `repeat(${overviewData.calendarWeekCount}, 32px)` }}
                      >
                      {overviewData.calendarDays.map((day) => {
                        const dateValue = new Date(`${day.key}T00:00:00`);
                        const date = dateValue.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric" });
                        const color = day.status === "outside"
                          ? dark ? "rgba(113,113,122,.16)" : "rgba(113,113,122,.12)"
                          : day.status === "unconfirmed"
                            ? dark ? "rgba(113,113,122,.38)" : "rgba(113,113,122,.28)"
                            : day.status === "no-spend"
                              ? "#14532d"
                              : day.expense > 0
                                ? spendingHeatmapColor(day.expense, overviewData.maximumDailyExpense)
                                : dark ? "rgba(255,255,255,.05)" : "rgba(24,24,27,.06)";
                        const statusText = day.status === "outside"
                          ? "вне периода учёта"
                          : day.status === "unconfirmed"
                            ? "пропуск не подтверждён"
                            : day.status === "no-spend"
                              ? "день без трат"
                              : "были расходы";
                        const confirmationHint = day.confirmationEligible
                          ? day.status === "unconfirmed"
                            ? " · нажмите, чтобы подтвердить отсутствие трат"
                            : " · нажмите, чтобы отменить подтверждение"
                          : "";
                        const title = `${date} · ${statusText} · расходы: ${overviewMoney(day.expense)}${day.income ? " · есть поступления" : ""}${confirmationHint}`;
                        return <TooltipPopup
                          key={day.key}
                          text={title}
                          className="relative z-0 flex items-center justify-center rounded-sm text-[10px] text-white outline-none hover:z-20 focus:z-20 focus-visible:ring-1 focus-visible:ring-[#10a37f]"
                          tabIndex={day.confirmationEligible ? -1 : 0}
                          style={{
                            backgroundColor: color,
                            gridColumn: day.weekday + 1,
                            gridRow: day.week + 1,
                          }}
                        >
                          {day.confirmationEligible
                            ? <button
                              type="button"
                              aria-label={`${day.status === "unconfirmed" ? "Подтвердить" : "Отменить подтверждение"} отсутствия трат за ${date}`}
                              onClick={() => toggleCalendarDayConfirmation(day.key)}
                              className="absolute inset-0 flex h-full w-full items-center justify-center rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-[#10a37f]"
                            >
                              <span style={{ textShadow: "0 1px 2px rgba(0,0,0,.95), 0 0 3px rgba(0,0,0,.85)" }}>{day.day}</span>
                              {day.status === "unconfirmed"
                                ? <CircleHelp size={10} className="absolute right-0.5 top-0.5 text-amber-300 drop-shadow" />
                                : <Check size={10} className="absolute right-0.5 top-0.5 text-emerald-300 drop-shadow" />}
                            </button>
                            : <span style={{ textShadow: "0 1px 2px rgba(0,0,0,.95), 0 0 3px rgba(0,0,0,.85)" }}>{day.day}</span>}
                          {day.income && <span className="absolute right-0.5 top-0.5 h-2.5 w-2.5 rounded-sm bg-white shadow-sm" />}
                        </TooltipPopup>;
                      })}
                      </div>
                    </>
                  )}
                  <div className="mt-3 flex items-center justify-end gap-1 text-[9px] text-zinc-500"><span>Меньше</span>{[0, 0.33, 0.66, 1].map((value) => <span key={value} className="h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: spendingHeatmapColor(value, 1) }} />)}<span>Больше</span><span className="ml-2 h-2 w-2 rounded-sm border border-zinc-300 bg-white dark:border-zinc-500" />Доход</div>
                </Card>
              </div>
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
                    <CardHeader title="Движение средств" subtitle="Доходы и расходы за последние 6 месяцев" helpText={"Сравнение доходов и расходов\nпо каждому из последних 6 месяцев."} />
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
                      <div className={`text-sm font-semibold ${isUncategorizedTransaction(transaction) ? "text-zinc-400" : transaction.kind === "income" ? "text-[#10a37f]" : transaction.kind === "transfer" ? "text-zinc-500" : ""}`}>{visibleMoneySign(transaction.kind === "income" ? "+" : transaction.kind === "expense" || transaction.kind === "transfer" && transaction.amount < 0 ? "−" : transaction.kind === "transfer" ? "+" : "")}{formatMoney(Math.abs(transaction.amount))}</div>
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
                  <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} className="h-9 rounded-lg border border-zinc-200 bg-white px-2 text-xs dark:border-white/[0.08] dark:bg-[#111114]"><option value="all">Все категории</option><option value="">Без категории</option>{operationCategoryOptions.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}</select>
                </div>
              </Card>
              {selectedTransactions.length > 0 && (
                <div className="fixed bottom-5 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-xl border border-violet-500/30 bg-[#17171b] px-3 py-2 text-white shadow-2xl md:left-[calc(50%+115px)]">
                  <span className="mr-1 text-xs">Выбрано: {selectedTransactions.length}</span>
                  <button onClick={() => { setBulkCategoryInput(""); setBulkActionError(""); setBulkCategoryModalOpen(true); }} className="rounded-lg border border-white/10 px-3 py-1.5 text-xs">Назначить категорию</button>
                  <button onClick={() => { setBulkActionError(""); setBulkDeleteModalOpen(true); }} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs">Удалить</button>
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
                      <span className="font-semibold text-rose-500">{visibleMoneySign("−")}{formatMoney(dayTransactions.filter((item) => item.kind === "expense").reduce((sum, item) => sum + Math.abs(item.amount), 0))}</span>
                    </div>
                    <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                      {dayTransactions.map((transaction) => (
                        <div key={transaction.id} className={`flex items-center gap-3 py-3 ${!transaction.category ? "rounded-lg bg-amber-500/[0.06] px-2" : ""}`}>
                          <input type="checkbox" checked={selectedTransactions.includes(transaction.id)} onChange={(event) => setSelectedTransactions((current) => event.target.checked ? [...current, transaction.id] : current.filter((id) => id !== transaction.id))} className="accent-violet-600" />
                          <button onClick={() => openTransactionEditor(transaction)} className={`grid h-10 w-10 place-items-center rounded-xl ${transaction.kind === "income" ? "bg-emerald-500/10 text-emerald-500" : transaction.kind === "transfer" ? "bg-zinc-500/10 text-zinc-500" : "bg-rose-500/10 text-rose-500"}`}>{transaction.kind === "income" ? <ArrowDownLeft size={18} /> : transaction.kind === "transfer" ? <ArrowLeftRight size={18} /> : <ArrowUpRight size={18} />}</button>
                          <button onClick={() => openTransactionEditor(transaction)} className="min-w-0 flex-1 text-left"><div className="truncate text-sm font-medium">{transaction.title}</div><div className="truncate text-xs text-zinc-500">{transaction.category || "Категория не назначена"} · {transaction.account_id == null ? "Счёт не указан" : accountNameById.get(transaction.account_id)}{transaction.comment ? ` · ${transaction.comment}` : ""}</div></button>
                          <div className={`text-sm font-semibold ${transaction.kind === "income" ? "text-emerald-500" : transaction.kind === "transfer" ? "text-zinc-500" : "text-zinc-950 dark:text-zinc-100"}`}>{visibleMoneySign(transaction.kind === "income" ? "+" : transaction.kind === "expense" ? "−" : "↔")}{formatMoney(Math.abs(transaction.amount))}</div>
                          <button onClick={() => { setTransactionDeleteError(""); setTransactionDeleteTarget(transaction); }} className="text-zinc-400 hover:text-rose-500" aria-label="Удалить"><Trash2 size={15} /></button>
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
                      {operationPageWindowStart > 1 && <>
                        <button onClick={() => setOperationPage(1)} disabled={currentOperationPage === 1} aria-label="Первая страница" className="h-8 rounded-lg border border-zinc-200 px-2 text-xs disabled:opacity-40 dark:border-white/[0.08]">1</button>
                        {operationPageWindowStart > 2 && <span className="px-1 text-xs text-zinc-500">…</span>}
                      </>}
                      <button onClick={() => setOperationPage((page) => Math.max(1, page - 1))} disabled={currentOperationPage === 1} className="h-8 rounded-lg border border-zinc-200 px-3 text-xs disabled:opacity-40 dark:border-white/[0.08]">Назад</button>
                      {operationPageNumbers.map((page) => (
                        <button key={page} onClick={() => setOperationPage(page)} aria-current={page === currentOperationPage ? "page" : undefined} className={`h-8 min-w-8 rounded-lg px-2 text-xs ${page === currentOperationPage ? "bg-violet-600 text-white" : "border border-zinc-200 dark:border-white/[0.08]"}`}>{page}</button>
                      ))}
                      {operationPageWindowEnd < operationPageCount && <>
                        {operationPageWindowEnd < operationPageCount - 1 && <span className="px-1 text-xs text-zinc-500">…</span>}
                        <button onClick={() => setOperationPage(operationPageCount)} disabled={currentOperationPage === operationPageCount} aria-label="Последняя страница" className="h-8 min-w-8 rounded-lg border border-zinc-200 px-2 text-xs disabled:opacity-40 dark:border-white/[0.08]">{operationPageCount}</button>
                      </>}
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
                  return <div key={asset.id} className="flex items-center gap-3"><div className="grid h-9 w-9 place-items-center rounded-lg text-[11px] font-bold" style={{ color: asset.color, backgroundColor: `${asset.color}18` }}>{asset.symbol.slice(0, 3)}</div><div className="min-w-0 flex-1"><div className="text-sm font-medium">{asset.symbol}</div><div className="text-xs text-zinc-500">{asset.quantity} шт.</div></div><div className="text-right"><div className="text-sm font-medium">{formatMoney(asset.quantity * asset.current_price)}</div><div className={`text-xs ${profit >= 0 ? "text-emerald-500" : "text-rose-500"}`}>{visibleMoneySign(profit >= 0 ? "+" : "")}{formatMoney(profit)}</div></div></div>;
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
                      <button onClick={() => { setCategoryDeleteError(""); setCategoryDeleteTarget(category); }} className="text-zinc-400 hover:text-rose-500"><Trash2 size={14} /></button>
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
                    if (option.kind === "income" || option.kind === "expense") {
                      const selectedCategory = findCategoryForKind(transactionCategoryInput, option.kind);
                      if (!selectedCategory && transactionCategoryInput) {
                        setTransactionCategoryInput("");
                      }
                    }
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
                  <label className="text-xs text-zinc-500">Категория
                    <select name="category" value={transactionCategoryInput} onChange={(event) => setTransactionCategoryInput(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">
                      <option value="">Без категории</option>
                      {editingTransaction && transactionCategoryInput && !categorySuggestions.some((category) => category.name === transactionCategoryInput) && <option value={transactionCategoryInput} disabled>{transactionCategoryInput} (уже назначена)</option>}
                      {categorySuggestions.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}
                    </select>
                  </label>
                </div>
                <label className="block text-xs text-zinc-500">Комментарий или заметка<input name="comment" autoComplete="off" defaultValue={editingTransaction?.comment || ""} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
                <label className="block text-xs text-zinc-500">Теги, через запятую<input name="tags" autoComplete="off" value={transactionTagsInput} onChange={(event) => setTransactionTagsInput(event.target.value)} placeholder="#оплата, семья" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
                {assignedTags.length > 0 && (
                  <div className="-mt-2 flex flex-wrap gap-1.5" aria-label="Присвоенные теги">
                    {assignedTags.map((tag, index) => (
                      <button key={`${tag.toLocaleLowerCase("ru-RU")}-${index}`} type="button" onClick={() => {
                        const tagKey = tag.toLocaleLowerCase("ru-RU");
                        setTransactionTagsInput(transactionTagsInput.split(",")
                          .map((item) => item.trim())
                          .filter((item) => item && item.toLocaleLowerCase("ru-RU") !== tagKey)
                          .join(", "));
                      }} aria-label={`Удалить тег ${tag}`} title={`Удалить тег ${tag}`} className="inline-flex items-center gap-1 rounded-full bg-violet-500/10 px-2 py-1 text-[10px] text-violet-700 hover:bg-rose-500/10 hover:text-rose-600 dark:text-violet-300 dark:hover:text-rose-400">
                        {tag}<X size={11} />
                      </button>
                    ))}
                  </div>
                )}
                {suggestedTags.length > 0 && (
                  <div className="-mt-2 flex flex-wrap gap-1.5" aria-label="Ранее использованные теги">
                    {suggestedTags.map((tag) => (
                      <button key={tag.toLocaleLowerCase("ru-RU")} type="button" onClick={() => {
                        const currentTags = transactionTagsInput.split(",").map((item) => item.trim()).filter(Boolean);
                        if (!currentTags.some((item) => item.toLocaleLowerCase("ru-RU") === tag.toLocaleLowerCase("ru-RU"))) {
                          setTransactionTagsInput([...currentTags, tag].join(", "));
                        }
                      }} className="rounded-full border border-zinc-200 px-2 py-1 text-[10px] text-zinc-500 hover:border-violet-500 hover:text-violet-600 dark:border-white/[0.09]">
                        {tag}
                      </button>
                    ))}
                  </div>
                )}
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
              setCategoryKind(parent?.kind || "expense");
            }} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"><option value="">Основная категория</option>{sortedCategories.filter((category) => !category.parent_id).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
            <label className="block text-xs text-zinc-500">Тип категории<select name="kind" value={categoryKind} disabled={Boolean(categoryParentId)} onChange={(event) => {
              const kind = event.target.value;
              if (kind === "income" || kind === "expense" || kind === "investment" || kind === "both") setCategoryKind(kind);
            }} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm disabled:opacity-60 dark:border-white/[0.09]"><option value="expense">Расход</option><option value="income">Доход</option><option value="investment">Инвестиции</option>{categoryKind === "both" && <option value="both" disabled>Доходы и расходы (устаревший тип)</option>}</select></label>
            {categoryParentId && <p className="-mt-2 text-xs text-zinc-500">Тип подкатегории наследуется от родительской категории.</p>}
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
                    <button type="button" onClick={() => openCategoryEditor(parent)} className="text-zinc-400 hover:text-[#10a37f]" aria-label={`Редактировать категорию ${parent.name}`}><Pencil size={14} /></button>
                    <button type="button" onClick={() => { setCategoryDeleteError(""); setCategoryDeleteTarget(parent); }} className="text-zinc-400 hover:text-rose-500" aria-label={`Удалить категорию ${parent.name}`}><Trash2 size={14} /></button>
                  </div>
                  {sortedCategories.filter((category) => category.parent_id === parent.id).map((child) => (
                    <div key={child.id} className="ml-5 mt-2 flex items-center gap-2">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: child.color }} />
                      <span className="min-w-0 flex-1 truncate text-sm text-zinc-500">{child.name}</span>
                      <button type="button" onClick={() => openCategoryEditor(child)} className="text-zinc-400 hover:text-[#10a37f]" aria-label={`Редактировать категорию ${child.name}`}><Pencil size={13} /></button>
                      <button type="button" onClick={() => { setCategoryDeleteError(""); setCategoryDeleteTarget(child); }} className="text-zinc-400 hover:text-rose-500" aria-label={`Удалить категорию ${child.name}`}><Trash2 size={13} /></button>
                    </div>
                  ))}
                </div>
              ))}
              {sortedCategories.filter((category) => category.parent_id && !categories.some((item) => item.id === category.parent_id)).map((category) => (
                <div key={category.id} className="flex items-center gap-2 rounded-lg border border-zinc-200 p-3 dark:border-white/[0.08]">
                  <span className="h-3 w-3 rounded-full" style={{ backgroundColor: category.color }} />
                  <span className="min-w-0 flex-1 truncate text-sm">{category.name}</span>
                  <button type="button" onClick={() => openCategoryEditor(category)} className="text-zinc-400 hover:text-[#10a37f]" aria-label={`Редактировать категорию ${category.name}`}><Pencil size={14} /></button>
                  <button type="button" onClick={() => { setCategoryDeleteError(""); setCategoryDeleteTarget(category); }} className="text-zinc-400 hover:text-rose-500" aria-label={`Удалить категорию ${category.name}`}><Trash2 size={14} /></button>
                </div>
              ))}
              {categories.length === 0 && <p className="py-4 text-center text-sm text-zinc-500">Категорий пока нет</p>}
            </div>
          </div>
        </Modal>
      )}

      {editingCategory && (
        <Modal title="Редактировать категорию" close={() => setEditingCategory(null)}>
          <form onSubmit={updateCategory} autoComplete="off" className="space-y-4">
            <label className="block text-xs text-zinc-500">
              Название
              <input
                autoFocus
                required
                value={categoryEditName}
                onChange={(event) => setCategoryEditName(event.target.value)}
                className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"
              />
            </label>
            {editingCategory.parent_id === null ? (
              <label className="block text-xs text-zinc-500">
                Тип категории
                <select
                  value={categoryEditKind}
                  onChange={(event) => {
                    const kind = event.target.value;
                    if (kind === "income" || kind === "expense" || kind === "investment" || kind === "both") setCategoryEditKind(kind);
                  }}
                  className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"
                >
                  <option value="expense">Расход</option>
                  <option value="income">Доход</option>
                  <option value="investment">Инвестиции</option>
                  {categoryEditKind === "both" && <option value="both" disabled>Доходы и расходы (устаревший тип)</option>}
                </select>
              </label>
            ) : (
              <p className="text-xs text-zinc-500">Тип подкатегории наследуется от родительской категории.</p>
            )}
            {categoryEditError && <p role="alert" className="text-sm text-rose-500">{categoryEditError}</p>}
            <div className="grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setEditingCategory(null)} disabled={categoryUpdating} className="h-10 rounded-lg border border-zinc-200 text-sm disabled:opacity-50 dark:border-white/[0.09]">Отмена</button>
              <button type="submit" disabled={categoryUpdating || !categoryEditName.trim()} className="h-10 rounded-lg bg-violet-600 text-sm font-medium text-white disabled:opacity-50">{categoryUpdating ? "Сохранение..." : "Сохранить"}</button>
            </div>
          </form>
        </Modal>
      )}

      {transactionDeleteTarget && (
        <Modal title="Удалить операцию?" close={() => setTransactionDeleteTarget(null)}>
          <p className="text-sm">Удалить операцию «{transactionDeleteTarget.title}»?</p>
          {transactionDeleteTarget.transfer_group_id && <p className="mt-2 text-xs text-zinc-500">Будут удалены обе стороны перевода.</p>}
          {transactionDeleteError && <p role="alert" className="mt-3 text-sm text-rose-500">{transactionDeleteError}</p>}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setTransactionDeleteTarget(null)} disabled={transactionDeleteSaving} className="h-10 rounded-lg border border-zinc-200 text-sm disabled:opacity-50 dark:border-white/[0.09]">Отмена</button>
            <button type="button" onClick={() => { if (transactionDeleteTarget) void deleteTransaction(transactionDeleteTarget); }} disabled={transactionDeleteSaving} className="h-10 rounded-lg bg-rose-600 text-sm font-medium text-white disabled:opacity-50">{transactionDeleteSaving ? "Удаление..." : "Удалить"}</button>
          </div>
        </Modal>
      )}

      {bulkCategoryModalOpen && (
        <Modal title="Изменить категорию выбранных операций" close={() => setBulkCategoryModalOpen(false)}>
          <p className="text-sm text-zinc-500">Операций выбрано: {selectedTransactions.length}</p>
          <label className="mt-4 block text-xs text-zinc-500">Новая категория
            <select value={bulkCategoryInput} onChange={(event) => setBulkCategoryInput(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">
              <option value="">Выберите категорию</option>
              {bulkCategoryOptions.map((category) => <option key={category.id} value={category.name}>{category.name}</option>)}
            </select>
          </label>
          {bulkActionError && <p role="alert" className="mt-3 text-sm text-rose-500">{bulkActionError}</p>}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setBulkCategoryModalOpen(false)} disabled={bulkActionSaving} className="h-10 rounded-lg border border-zinc-200 text-sm disabled:opacity-50 dark:border-white/[0.09]">Отмена</button>
            <button type="button" onClick={() => void bulkTransactionAction("category")} disabled={bulkActionSaving} className="h-10 rounded-lg bg-violet-600 text-sm font-medium text-white disabled:opacity-50">{bulkActionSaving ? "Сохранение..." : "Применить"}</button>
          </div>
        </Modal>
      )}

      {bulkDeleteModalOpen && (
        <Modal title="Удалить выбранные операции?" close={() => setBulkDeleteModalOpen(false)}>
          <p className="text-sm">Будут удалены выбранные операции: {selectedTransactions.length}.</p>
          <p className="mt-2 text-xs text-zinc-500">Если выбран перевод, удалятся обе его стороны.</p>
          {bulkActionError && <p role="alert" className="mt-3 text-sm text-rose-500">{bulkActionError}</p>}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setBulkDeleteModalOpen(false)} disabled={bulkActionSaving} className="h-10 rounded-lg border border-zinc-200 text-sm disabled:opacity-50 dark:border-white/[0.09]">Отмена</button>
            <button type="button" onClick={() => void bulkTransactionAction("delete")} disabled={bulkActionSaving} className="h-10 rounded-lg bg-rose-600 text-sm font-medium text-white disabled:opacity-50">{bulkActionSaving ? "Удаление..." : "Удалить"}</button>
          </div>
        </Modal>
      )}

      {categoryDeleteTarget && (
        <Modal title={`Удалить категорию «${categoryDeleteTarget.name}»?`} close={() => setCategoryDeleteTarget(null)}>
          {categoryDeleteCount > 0
            ? <p className="text-sm">В этой категории {categoryDeleteCount} операций. Они будут перенесены в «Без категории».</p>
            : <p className="text-sm">Операций в этой категории нет.</p>}
          <p className="mt-2 text-xs text-zinc-500">Данные операций сохранятся. Подкатегории останутся и будут перенесены на уровень выше.</p>
          {categoryDeleteError && <p role="alert" className="mt-3 text-sm text-rose-500">{categoryDeleteError}</p>}
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setCategoryDeleteTarget(null)} disabled={categoryDeleting} className="h-10 rounded-lg border border-zinc-200 text-sm disabled:opacity-50 dark:border-white/[0.09]">Отмена</button>
            <button type="button" onClick={() => { if (categoryDeleteTarget) void deleteCategory(categoryDeleteTarget); }} disabled={categoryDeleting} className="h-10 rounded-lg bg-rose-600 text-sm font-medium text-white disabled:opacity-50">{categoryDeleting ? "Удаление..." : categoryDeleteCount > 0 ? "Удалить и перенести" : "Удалить категорию"}</button>
          </div>
        </Modal>
      )}

      {accountModalOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && setAccountModalOpen(false)}>
          <form ref={accountFormRef} onSubmit={saveAccount} autoComplete="off" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xl dark:border-white/[0.08] dark:bg-[#121216]">
            <div className="mb-5 flex items-center justify-between"><h2 className="font-semibold">{editingAccount ? "Редактировать счёт" : "Новый счёт"}</h2><button type="button" onClick={() => setAccountModalOpen(false)} aria-label="Закрыть" className="text-zinc-500"><X size={18} /></button></div>
            <div className="space-y-4">
              <label className="block text-xs text-zinc-500">Название счета<input name="name" required autoComplete="off" defaultValue={editingAccount?.name} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm outline-none focus:border-violet-500 dark:border-white/[0.09]" /></label>
              <label className="block text-xs text-zinc-500">Банк или организация<input name="bank" autoComplete="off" placeholder="Введите название банка" defaultValue={editingAccount?.bank} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm outline-none focus:border-violet-500 dark:border-white/[0.09]" /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs text-zinc-500">Вид счёта<select name="account_type" value={accountType} onChange={(event) => {
                  const nextType = event.target.value;
                  setAccountType(nextType);
                  setAccountLiquid(isLiquidAccountType(nextType));
                }} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"><option value="Карта">Карта</option><option value="Накопительный счёт">Накопительный счёт</option><option value="Вклад">Вклад</option><option value="Кредитный счёт">Кредитный счёт</option><option value="Наличные">Наличные</option>{editingAccount && editingAccount.account_type !== "Займы" && !["Карта", "Накопительный счёт", "Вклад", "Кредитный счёт", "Наличные"].includes(editingAccount.account_type) && <option value={editingAccount.account_type}>{editingAccount.account_type}</option>}</select></label>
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
              <label className="flex items-center gap-2 text-sm"><input name="is_liquid" type="checkbox" checked={accountLiquid} onChange={(event) => setAccountLiquid(event.target.checked)} className="accent-violet-600" />Ликвидный счёт</label>
              {isInterestBearingAccount(accountType) && (
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-zinc-500">Процентная ставка, %<input name="interest_rate" type="number" min="0" max="1000" step="0.01" defaultValue={editingAccount?.interest_rate ?? ""} placeholder="Необязательно" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>
                  {isSavingsAccount(accountType) && <label className="text-xs text-zinc-500">Начисление процентов<select name="interest_basis" defaultValue={editingAccount?.interest_basis || "daily"} className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]"><option value="daily">На ежедневный остаток</option><option value="minimum">На минимальный остаток</option></select></label>}
                  {isCreditAccount(accountType) && <label className="text-xs text-zinc-500">Размер кредита<input name="credit_amount" type="number" min="0" step="0.01" defaultValue={editingAccount?.credit_amount ?? ""} placeholder="Необязательно" className="mt-1.5 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" /></label>}
                </div>
              )}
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

      {accountAdjustmentPrompt && (
        <Modal title="Создать операцию корректировки?" close={() => {
          accountAdjustmentDecision.current = null;
          setAccountAdjustmentPrompt(null);
        }}>
          <p className="text-sm leading-6 text-zinc-600 dark:text-zinc-300">
            Баланс изменится на <span className={accountAdjustmentPrompt.difference < 0 ? "font-semibold text-rose-500" : "font-semibold text-emerald-500"}>
              {formatMoney(accountAdjustmentPrompt.difference, accountAdjustmentPrompt.currency)}
            </span>. Создать связанную операцию? Её категорию можно будет выбрать из ваших категорий и отредактировать в стандартной форме.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => resolveAccountAdjustment(false)} className="h-10 rounded-lg border border-zinc-200 text-sm dark:border-white/[0.09]">Без операции</button>
            <button type="button" onClick={() => resolveAccountAdjustment(true)} className="h-10 rounded-lg bg-violet-600 text-sm font-medium text-white hover:bg-violet-500">Создать и сохранить</button>
          </div>
        </Modal>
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
              <p className="text-xs text-zinc-500">Текущий баланс</p><p className={`mt-1 text-3xl font-semibold ${selectedAccount.balance < 0 ? "text-rose-500" : "text-emerald-500"}`}>{formatMoney(selectedAccount.balance, selectedAccount.currency)}</p>
              <div className="mt-4 grid grid-cols-2 gap-3"><div className="rounded-xl bg-emerald-500/[0.07] p-3"><p className="text-xs text-zinc-500">Приход за текущий месяц</p><p className="mt-1 font-semibold text-emerald-500">{formatMoney(selectedAccountMonthTransactions.filter((t) => t.kind === "income").reduce((sum, t) => sum + Math.abs(t.amount), 0), selectedAccount.currency)}</p></div><div className="rounded-xl bg-rose-500/[0.07] p-3"><p className="text-xs text-zinc-500">Расход за текущий месяц</p><p className="mt-1 font-semibold text-rose-500">{formatMoney(selectedAccountMonthTransactions.filter((t) => t.kind === "expense").reduce((sum, t) => sum + Math.abs(t.amount), 0), selectedAccount.currency)}</p></div></div>
            </div>
            {(selectedAccount.interest_rate !== null || isSavingsAccount(selectedAccount.account_type) || selectedAccount.credit_amount !== null) && (
              <section className="mt-5 rounded-xl border border-zinc-200 p-4 dark:border-white/[0.08]">
                <h3 className="mb-3 text-sm font-semibold">Параметры счёта</h3>
                <dl className="space-y-2 text-xs">
                  {selectedAccount.interest_rate !== null && <div className="flex justify-between gap-3"><dt className="text-zinc-500">Процентная ставка</dt><dd className="text-right font-medium">{selectedAccount.interest_rate}%</dd></div>}
                  {isSavingsAccount(selectedAccount.account_type) && <div className="flex justify-between gap-3"><dt className="text-zinc-500">Начисление процентов</dt><dd className="text-right font-medium">{selectedAccount.interest_basis === "minimum" ? "На минимальный остаток" : "На ежедневный остаток"}</dd></div>}
                  {isSavingsAccount(selectedAccount.account_type) && selectedAccount.interest_rate !== null && <div className="flex justify-between gap-3"><dt className="text-zinc-500">Оценка начислений в месяц</dt><dd className="text-right font-medium">~{formatMoney(selectedAccount.balance * selectedAccount.interest_rate / 1200, selectedAccount.currency)}</dd></div>}
                  {selectedAccount.credit_amount !== null && <div className="flex justify-between gap-3"><dt className="text-zinc-500">Размер кредита</dt><dd className="text-right font-medium">{formatMoney(selectedAccount.credit_amount, selectedAccount.currency)}</dd></div>}
                  {creditRepaymentLabel(selectedAccount) && <div className="flex justify-between gap-3"><dt className="text-zinc-500">Погашение</dt><dd className="text-right font-medium text-emerald-600 dark:text-emerald-400">{creditRepaymentLabel(selectedAccount)}</dd></div>}
                </dl>
              </section>
            )}
            <section className="mt-6 rounded-2xl border border-zinc-200 p-4 dark:border-white/[0.08]">
              <div className="mb-1 flex items-center gap-1.5">
                <h3 className="text-sm font-semibold">Баланс за последние 30 дней</h3>
                <HelpTooltip label="Баланс за последние 30 дней" text={"Изменение остатка выбранного счёта\nза последние 30 дней."} />
              </div>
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
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{statement.file_name}</p>
                      <p className="mt-1 text-xs text-zinc-500">
                        {statement.period_start && statement.period_end
                          ? `Период ${formatShortDate(statement.period_start)}–${formatShortDate(statement.period_end)} · `
                          : ""}
                        загружен {new Date(statement.imported_at).toLocaleDateString("ru-RU")} · распознано {statement.parsed}, добавлено {statement.created}
                      </p>
                    </div>
                    <button onClick={() => void deleteStatementImport(statement)} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-zinc-500 hover:bg-rose-500/10 hover:text-rose-500" aria-label={`Удалить импорт ${statement.file_name}`} title="Удалить импорт"><Trash2 size={15} /></button>
                  </div>
                ))}
                {!statementImportsLoading && statementImports.length === 0 && <p className="py-3 text-xs text-zinc-500">Выписки ещё не загружались</p>}
              </div>
            </section>
            <section className="mt-6">
              <div className="mb-2 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold">Последние операции</h3>
                <button type="button" onClick={() => {
                  setAccountFilter(String(selectedAccount.id));
                  setPeriodPreset("all");
                  setDateFrom("");
                  setDateTo("");
                  setKindFilter("all");
                  setCategoryFilter("all");
                  setTransactionSearch("");
                  setSelectedTransactions([]);
                  setOperationPage(1);
                  setSelectedAccount(null);
                  setActiveNav("Операции");
                }} className="shrink-0 text-xs font-medium text-violet-600 hover:text-violet-500">
                  Все операции по счёту →
                </button>
              </div>
              {selectedAccountTransactions.length === 0
                ? <p className="py-3 text-xs text-zinc-500">Операций по этому счёту пока нет</p>
                : <div className="divide-y divide-zinc-100 dark:divide-white/[0.06]">
                  {selectedAccountTransactions.slice(0, 5).map((transaction) => (
                    <div key={transaction.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm">{transaction.title}</p>
                        <p className="mt-0.5 text-xs text-zinc-500">{formatShortDate(transaction.date)}{transaction.category ? ` · ${transaction.category}` : ""}</p>
                      </div>
                      <span className={`shrink-0 text-sm font-medium ${transaction.amount < 0 ? "text-rose-500" : "text-emerald-500"}`}>{formatMoney(transaction.amount, selectedAccount.currency)}</span>
                    </div>
                  ))}
                </div>}
            </section>
            <div className="mt-6"><h3 className="text-sm font-semibold">Заметки</h3><p className="mt-2 whitespace-pre-wrap text-sm text-zinc-500">{selectedAccount.notes || "Заметок нет"}</p></div>
            <div className="mt-6 flex flex-wrap gap-2">
              <button onClick={() => { setEditingAccount(selectedAccount); setAccountColor(selectedAccount.color || "#8b5cf6"); setAccountSaveError(""); setAccountModalOpen(true); }} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">Редактировать</button>
              <button onClick={() => toggleArchive(selectedAccount)} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">{selectedAccount.archived ? "Вернуть из архива" : "Архивировать"}</button>
              <button onClick={() => { setAccountDeleteTarget(selectedAccount); setAccountDeleteError(""); }} className="h-9 rounded-lg border border-rose-500/30 px-3 text-sm text-rose-500">Удалить</button>
            </div>
          </aside>
        </div>
      )}
      {goalModalOpen && (
        <Modal title={editingGoal ? "Редактировать цель" : "Новая цель"} close={() => setGoalModalOpen(false)}>
          <form
            onSubmit={(event) => {
              event.preventDefault();
            }}
            className="space-y-4"
          >
            <label className="block text-xs text-zinc-500">Название
              <input value={goalForm.name} onChange={(event) => setGoalForm((value) => ({ ...value, name: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" placeholder="Например, Подушка безопасности" />
            </label>
            <div className="grid grid-cols-[1fr_120px] gap-3">
              <label className="block text-xs text-zinc-500">Целевая сумма
                <input type="number" min="0" step="0.01" value={goalForm.target} onChange={(event) => setGoalForm((value) => ({ ...value, target: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" />
              </label>
              <label className="block text-xs text-zinc-500">Валюта
                <select value={goalForm.currency} onChange={(event) => setGoalForm((value) => ({ ...value, currency: event.target.value as "RUB" | "USD" }))} className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">
                  <option value="RUB">₽ RUB</option>
                  <option value="USD">$ USD</option>
                </select>
              </label>
            </div>
            <label className="block text-xs text-zinc-500">Дедлайн
              <input type="date" value={goalForm.deadline} onChange={(event) => setGoalForm((value) => ({ ...value, deadline: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" />
            </label>
            <label className="block text-xs text-zinc-500">Режим накопления
              <select value={goalForm.linkedType} onChange={(event) => setGoalForm((value) => ({ ...value, linkedType: event.target.value as Goal["linkedType"], linkedId: "" }))} className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">
                <option value="manual">Ручной режим</option>
                <option value="account">Привязать счёт</option>
                <option value="broker">Привязать брокерский портфель</option>
              </select>
            </label>
            {goalForm.linkedType === "account" && (
              <label className="block text-xs text-zinc-500">Счёт
                <select value={goalForm.linkedId} onChange={(event) => setGoalForm((value) => ({ ...value, linkedId: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">
                  <option value="">Выберите счёт</option>
                  {accounts.filter((account) => !account.archived).map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.balance, account.currency)}</option>)}
                </select>
              </label>
            )}
            {goalForm.linkedType === "broker" && (
              <label className="block text-xs text-zinc-500">Портфель
                <select value={goalForm.linkedId} onChange={(event) => setGoalForm((value) => ({ ...value, linkedId: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]">
                  <option value="">Выберите портфель</option>
                  <option value="all">Весь портфель</option>
                  {brokerPortfolio?.accounts.map((account) => <option key={account.id} value={account.id}>{account.name} · {formatMoney(account.value_rub, "RUB")}</option>)}
                </select>
              </label>
            )}
            {goalForm.linkedType === "manual" && (
              <label className="block text-xs text-zinc-500">Начальная накопленная сумма
                <input type="number" min="0" step="0.01" value={goalForm.startValue} onChange={(event) => setGoalForm((value) => ({ ...value, startValue: event.target.value }))} className="mt-1 h-10 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" />
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setGoalModalOpen(false)} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">Отмена</button>
              <button
                type="button"
                onClick={() => {
                  const target = Number(goalForm.target);
                  if (!goalForm.name.trim() || !Number.isFinite(target) || target <= 0) return;
                  if (goalForm.linkedType !== "manual" && !goalForm.linkedId) return;
                  const base = {
                    name: goalForm.name.trim(),
                    target,
                    currency: goalForm.currency,
                    deadline: goalForm.deadline,
                    linkedType: goalForm.linkedType,
                    linkedId: goalForm.linkedId,
                    startValue: goalForm.linkedType === "manual" ? Math.max(0, Number(goalForm.startValue) || 0) : 0,
                    color: goalForm.color,
                  };
                  if (editingGoal) {
                    setGoals((items) => items.map((goal) => goal.id === editingGoal.id ? { ...goal, ...base } : goal));
                  } else {
                    setGoals((items) => [{
                      id: `goal-${Date.now()}-${Math.random().toString(16).slice(2)}`,
                      ...base,
                      icon: "target",
                      createdAt: new Date().toISOString(),
                      completedAt: null,
                      archived: false,
                      transactions: [],
                    }, ...items]);
                  }
                  setGoalModalOpen(false);
                }}
                className="h-9 rounded-lg bg-[#10a37f] px-3 text-sm font-medium text-white"
              >
                {editingGoal ? "Сохранить" : "Создать цель"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {selectedGoal && (() => {
        const goal = goals.find((item) => item.id === selectedGoal.id) || selectedGoal;
        const progress = goalProgress(goal);
        const percent = goal.target > 0 ? Math.min(100, progress / goal.target * 100) : 0;
        const status = goalStatus(goal);
        const monthlyData = Array.from({ length: 6 }, (_, index) => {
          const date = new Date();
          date.setMonth(date.getMonth() - (5 - index));
          const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
          const fact = goal.transactions.filter((transaction) => transaction.date.startsWith(monthKey) && transaction.kind === "contribution").reduce((sum, transaction) => sum + transaction.amount, 0);
          return { label: date.toLocaleDateString("ru-RU", { month: "short" }), fact, plan: goal.target / 6 * (index + 1) };
        });
        return (
          <div className="fixed inset-0 z-40 flex justify-end bg-black/30 backdrop-blur-[2px]" onMouseDown={(event) => event.target === event.currentTarget && setSelectedGoal(null)}>
            <aside className="h-full w-full max-w-lg overflow-y-auto border-l border-zinc-200 bg-white p-5 shadow-2xl dark:border-white/[0.08] dark:bg-[#111114]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-11 w-11 place-items-center rounded-xl" style={{ backgroundColor: `${goal.color}18`, color: goal.color }}><Target size={21} /></div>
                  <div><h2 className="font-semibold">{goal.name}</h2><p className="mt-1 text-xs text-zinc-500">{goal.deadline ? `Дедлайн ${new Date(`${goal.deadline}T12:00:00`).toLocaleDateString("ru-RU")}` : "Дедлайн не задан"}</p></div>
                </div>
                <button type="button" onClick={() => setSelectedGoal(null)} className="text-zinc-500"><X size={18} /></button>
              </div>
              <div className="mt-5 rounded-[18px] border border-zinc-100 p-4 dark:border-white/[0.06]">
                <div className="flex items-end justify-between gap-3"><p className="text-2xl font-semibold">{formatMoney(progress, goal.currency)}</p><p className="text-sm text-zinc-500">{Math.round(percent)}% из {formatMoney(goal.target, goal.currency)}</p></div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/[0.08]"><div className="h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: goal.color }} /></div>
                <p className={`mt-3 text-xs ${status.tone === "warning" ? "text-amber-500" : status.tone === "positive" ? "text-emerald-500" : "text-[#10a37f]"}`}>
                  {status.label}{status.monthly !== null ? ` • рекомендовано ${formatMoney(status.monthly, goal.currency)}/мес` : ""}
                </p>
              </div>

              <div className="mt-5">
                <h3 className="text-sm font-semibold">Рост накоплений</h3>
                <div className="mt-3 h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={monthlyData} margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
                      <CartesianGrid vertical={false} stroke="rgba(127,127,127,.12)" />
                      <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 10 }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fill: "#9ca3af", fontSize: 10 }} />
                      <Tooltip />
                      <Bar dataKey="fact" name="Факт" fill={goal.color} radius={[4, 4, 0, 0]} maxBarSize={20} />
                      <Line dataKey="plan" name="План" type="monotone" stroke="#a1a1aa" strokeDasharray="5 4" dot={false} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="mt-5 rounded-[18px] border border-zinc-100 p-4 dark:border-white/[0.06]">
                <h3 className="text-sm font-semibold">Быстрое пополнение</h3>
                <div className="mt-3 flex gap-2">
                  <input type="number" min="0" step="0.01" value={goalQuickAmount} onChange={(event) => setGoalQuickAmount(event.target.value)} className="h-10 min-w-0 flex-1 rounded-lg border border-zinc-200 bg-transparent px-3 text-sm dark:border-white/[0.09]" placeholder="Сумма" />
                  <button type="button" onClick={() => {
                    const amount = Number(goalQuickAmount);
                    if (!Number.isFinite(amount) || amount <= 0) { setGoalQuickError("Введите сумму больше нуля"); return; }
                    setGoals((items) => items.map((item) => item.id === goal.id ? { ...item, transactions: [{ id: `tx-${Date.now()}`, date: new Date().toISOString(), amount, kind: "contribution", comment: goalQuickComment.trim() }, ...item.transactions] } : item));
                    setGoalQuickAmount("");
                    setGoalQuickComment("");
                    setGoalQuickError("");
                  }} className="h-10 rounded-lg bg-[#10a37f] px-3 text-sm font-medium text-white">Добавить</button>
                </div>
                <input value={goalQuickComment} onChange={(event) => setGoalQuickComment(event.target.value)} className="mt-2 h-9 w-full rounded-lg border border-zinc-200 bg-transparent px-3 text-xs dark:border-white/[0.09]" placeholder="Комментарий" />
                {goalQuickError && <p className="mt-2 text-xs text-rose-500">{goalQuickError}</p>}
              </div>

              <div className="mt-5">
                <h3 className="text-sm font-semibold">История пополнений</h3>
                <div className="mt-2 divide-y divide-zinc-100 dark:divide-white/[0.06]">
                  {goal.transactions.length === 0 ? <p className="py-4 text-xs text-zinc-500">Пополнений пока нет</p> : goal.transactions.map((transaction) => (
                    <div key={transaction.id} className="flex items-center justify-between gap-3 py-3">
                      <div><p className="text-sm">{transaction.comment || (transaction.kind === "contribution" ? "Пополнение" : "Списание")}</p><p className="mt-1 text-xs text-zinc-500">{new Date(transaction.date).toLocaleDateString("ru-RU")}</p></div>
                      <span className={`text-sm font-semibold ${transaction.kind === "withdrawal" ? "text-rose-500" : "text-emerald-500"}`}>{transaction.kind === "withdrawal" ? "−" : "+"}{formatMoney(transaction.amount, goal.currency)}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-2">
                <button type="button" onClick={() => {
                  setEditingGoal(goal);
                  setGoalForm({ name: goal.name, target: String(goal.target), currency: goal.currency, deadline: goal.deadline, linkedType: goal.linkedType, linkedId: goal.linkedId, startValue: String(goal.startValue), color: goal.color });
                  setSelectedGoal(null);
                  setGoalModalOpen(true);
                }} className="flex h-9 items-center gap-2 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]"><Pencil size={14} /> Редактировать</button>
                {!goal.archived && !goal.completedAt ? (
                  <>
                    <button type="button" onClick={() => { setGoals((items) => items.map((item) => item.id === goal.id ? { ...item, completedAt: new Date().toISOString(), archived: true } : item)); setSelectedGoal(null); }} className="h-9 rounded-lg border border-emerald-500/30 px-3 text-sm text-emerald-500">Завершить цель</button>
                    <button type="button" onClick={() => { setGoals((items) => items.map((item) => item.id === goal.id ? { ...item, archived: true } : item)); setSelectedGoal(null); }} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">Архивировать</button>
                  </>
                ) : (
                  <>
                    <button type="button" onClick={() => { setGoals((items) => items.map((item) => item.id === goal.id ? { ...item, archived: false, completedAt: null } : item)); setSelectedGoal(null); }} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">Вернуть в активные</button>
                    <button type="button" onClick={() => setGoalDeleteTarget(goal)} className="h-9 rounded-lg border border-rose-500/30 px-3 text-sm text-rose-500">Удалить</button>
                  </>
                )}
              </div>
            </aside>
          </div>
        );
      })()}

      {appDataConflictModalOpen && appDataConflicts.length > 0 && (
        <Modal
          title="Оставить данные в SQLite?"
          close={() => {
            setAppDataConflictModalOpen(false);
            setAppDataConflictError("");
          }}
        >
          <p className="text-sm leading-6 text-zinc-500">
            В SQLite останутся данные для: {appDataConflicts.map((key) => appDataSettingLabels[key]).join(", ")}.
            Будут удалены только соответствующие старые копии из хранилища этого браузера. Данные в SQLite не изменятся.
            Это действие нельзя отменить.
          </p>
          {appDataConflictError && <p role="alert" className="mt-3 text-sm text-rose-500">{appDataConflictError}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setAppDataConflictModalOpen(false);
                setAppDataConflictError("");
              }}
              className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={keepSqliteAndRemoveLegacyCopies}
              className="h-9 rounded-lg bg-rose-600 px-3 text-sm font-medium text-white"
            >
              Удалить старую копию
            </button>
          </div>
        </Modal>
      )}

      {goalDeleteTarget && (
        <Modal title="Удалить цель?" close={() => setGoalDeleteTarget(null)}>
          <p className="text-sm text-zinc-500">
            Цель «{goalDeleteTarget.name}» и вся её история пополнений будут удалены без возможности восстановления.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" onClick={() => setGoalDeleteTarget(null)} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">Отмена</button>
            <button
              type="button"
              onClick={() => {
                setGoals((items) => items.filter((goal) => goal.id !== goalDeleteTarget.id));
                if (selectedGoal?.id === goalDeleteTarget.id) setSelectedGoal(null);
                setGoalDeleteTarget(null);
              }}
              className="h-9 rounded-lg bg-rose-600 px-3 text-sm font-medium text-white"
            >
              Удалить цель
            </button>
          </div>
        </Modal>
      )}

      {accountDeleteTarget && (
        <Modal title="Удалить счёт?" close={() => {
          if (!accountDeleting) {
            setAccountDeleteTarget(null);
            setAccountDeleteError("");
          }
        }}>
          <p className="text-sm text-zinc-500">
            Счёт «{accountDeleteTarget.name}», все привязанные к нему операции и импорты выписок будут удалены без возможности восстановления.
          </p>
          {accountDeleteError && <p role="alert" className="mt-3 text-sm text-rose-500">{accountDeleteError}</p>}
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" disabled={accountDeleting} onClick={() => setAccountDeleteTarget(null)} className="h-9 rounded-lg border border-zinc-200 px-3 text-sm dark:border-white/[0.09]">Отмена</button>
            <button type="button" disabled={accountDeleting} onClick={() => void deleteAccount(accountDeleteTarget)} className="h-9 rounded-lg bg-rose-600 px-3 text-sm font-medium text-white disabled:opacity-60">{accountDeleting ? "Удаление..." : "Удалить счёт"}</button>
          </div>
        </Modal>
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
            selectPointFromPointer(event);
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
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-zinc-500">{selectedPoint.date}</span>
        <span className="text-sm font-semibold">{formatMoney(selectedPoint.balance, currency)}</span>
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

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-[18px] border border-[#eaecf0] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,.02)] dark:border-white/[0.07] dark:bg-[#111114] ${className}`}>{children}</div>;
}

function HelpTooltip({ label, text }: { label: string; text: string }) {
  return (
    <TooltipPopup text={text} className="inline-flex shrink-0" tabIndex={-1}>
      <button
        type="button"
        aria-label={`Справка: ${label}`}
        className="rounded-full text-zinc-400 outline-none transition hover:text-[#10a37f] focus-visible:ring-2 focus-visible:ring-[#10a37f]/50"
      >
        <CircleHelp size={14} />
      </button>
    </TooltipPopup>
  );
}

function TooltipPopup({
  text,
  children,
  className = "",
  style,
  tabIndex = 0,
}: {
  text: string;
  children: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  tabIndex?: number;
}) {
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [position, setPosition] = useState<{ left: number; top: number; maxHeight: number } | null>(null);
  const showTooltip = () => {
    const bounds = anchorRef.current?.getBoundingClientRect();
    if (!bounds) return;
    const width = Math.min(256, window.innerWidth - 16);
    const left = Math.max(8, Math.min(bounds.left, window.innerWidth - width - 8));
    const top = Math.min(bounds.bottom + 6, Math.max(8, window.innerHeight - 160));
    setPosition({ left, top, maxHeight: Math.max(80, window.innerHeight - top - 8) });
  };
  return (
    <span
      ref={anchorRef}
      className={className}
      style={style}
      onMouseEnter={showTooltip}
      onMouseLeave={() => setPosition(null)}
      onFocus={showTooltip}
      onBlur={() => setPosition(null)}
      aria-label={text}
      tabIndex={tabIndex}
    >
      {children}
      {position && (
        <span
          role="tooltip"
          style={{
            position: "fixed",
            left: position.left,
            top: position.top,
            width: "min(16rem, calc(100vw - 1rem))",
            maxHeight: position.maxHeight,
          }}
          className="pointer-events-none z-[100] overflow-y-auto whitespace-pre-line rounded-xl border border-zinc-200 bg-white px-3 py-2.5 text-xs font-normal leading-5 text-zinc-600 shadow-xl dark:border-white/[0.1] dark:bg-[#202024] dark:text-zinc-300"
        >
          {text}
        </span>
      )}
    </span>
  );
}

function CardHeader({ title, subtitle, helpText }: { title: string; subtitle: string; helpText?: string }) {
  return <div className="min-w-0"><div className="flex items-center gap-1.5"><h2 className="text-sm font-semibold">{title}</h2>{helpText && <HelpTooltip label={title} text={helpText} />}</div><p className="mt-1 text-xs text-zinc-500">{subtitle}</p></div>;
}

function MetricCard({ label, helpText, value, detail, detailValue, detailText, detailTone, detailRows, tone, featuredTone = "positive", icon, positive = false, featured = false, className = "", labelClassName = "" }: { label: string; helpText?: string; value: string; detail?: string; detailValue?: string; detailText?: string; detailTone?: "positive" | "negative"; detailRows?: { label: string; value: string; tone?: "positive" | "negative" }[]; tone?: "positive" | "negative"; featuredTone?: "positive" | "negative"; icon: React.ReactNode; positive?: boolean; featured?: boolean; className?: string; labelClassName?: string }) {
  const iconTone = tone ?? (positive ? "positive" : "negative");
  const toneClass = (valueTone?: "positive" | "negative") => valueTone === "positive"
    ? "text-emerald-500"
    : valueTone === "negative" ? "text-rose-500" : "";
  const featuredColor = featuredTone === "negative"
    ? "border-rose-500 bg-rose-500"
    : "border-[#10a37f] bg-[#10a37f]";
  return (
    <div className={`min-h-[148px] rounded-[18px] border p-4 shadow-[0_1px_2px_rgba(16,24,40,.02)] ${featured ? `${featuredColor} text-white` : "border-[#eaecf0] bg-white dark:border-white/[0.07] dark:bg-[#111114]"} ${className}`}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className={featured ? "text-xs text-white/75" : labelClassName || "text-xs text-zinc-500"}>{label}</span>
          {helpText && <HelpTooltip label={label} text={helpText} />}
        </div>
        <div className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${featured ? "bg-white/15 text-white" : iconTone === "positive" ? "bg-[#10a37f]/10 text-[#10a37f]" : "bg-rose-500/10 text-rose-500 dark:bg-white/[0.05]"}`}>
          {icon}
        </div>
      </div>
      <div className={`mt-3 whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight ${featured ? "" : toneClass(tone)}`}>{value}</div>
      {(detailValue || detailText) && (
        <div className="mt-1 text-xs">
          {detailValue && <span className={featured ? "text-white" : toneClass(detailTone)}>{detailValue}</span>}
          {detailText && <span className={featured ? "text-white/75" : "text-zinc-500"}>{detailValue ? " " : ""}{detailText}</span>}
        </div>
      )}
      {detail && <div className={`mt-1 whitespace-pre-line text-xs ${featured ? "text-white/75" : toneClass(detailTone) || "text-zinc-500"}`}>{detail}</div>}
      {detailRows && (
        <div className="mt-1.5 space-y-1.5">
          {detailRows.map((row) => (
            <div key={row.label} className="border-t border-zinc-100 pt-1.5 dark:border-white/[0.06]">
              <p className={featured ? "text-xs text-white/70" : "text-xs text-zinc-500"}>{row.label}</p>
              <p className={`whitespace-nowrap text-[clamp(1rem,1.4vw,1.5rem)] font-semibold tracking-tight ${featured ? "text-white" : toneClass(row.tone)}`}>{row.value}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function FinanceChartTooltip({
  active,
  payload,
  label,
  dark,
  money,
}: {
  active?: boolean;
  payload?: { name?: string; value?: number | string; color?: string }[];
  label?: string | number;
  dark: boolean;
  money: (value: number) => string;
}) {
  if (!active || !payload?.length) return null;
  return <div className={`min-w-36 rounded-lg border px-3 py-2 shadow-xl ${dark ? "border-white/10 bg-[#18181b] text-zinc-100" : "border-zinc-200 bg-white text-zinc-900"}`}>
    <p className="mb-1.5 text-xs text-zinc-500">{label}</p>
    <div className="space-y-1">
      {payload.filter((item) => item.value !== undefined).map((item, index) => <div key={`${item.name || "value"}-${index}`} className="flex items-center justify-between gap-4 text-xs">
        <span className="flex items-center gap-1.5 text-zinc-500"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />{item.name}</span>
        <span className="font-medium">{money(Number(item.value))}</span>
      </div>)}
    </div>
  </div>;
}

export default App;
