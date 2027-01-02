// Shared data model. All amounts are integers in the minor unit of their currency (øre, Rappen, cent).

export type AccountKind = 'cash' | 'credit' | 'tracking'
export type TargetType = 'monthly' | 'refill' | 'weekly' | 'bydate'

export interface CsvMapping {
  delimiter: string; skip: number; header: boolean; date: number; payee: number; memo: number
  amount: number; inflow: number; outflow: number; id: number; dateFormat: string; flip: boolean; multiplier: number
}
export interface Account {
  id: string; name: string; currency: string; kind: AccountKind; closed?: boolean; sort: number; csv?: CsvMapping | null; deleted?: boolean
  // Last comparison with the balance shown by the bank
  checked?: { date: string; amount: number } | null
  loan?: LoanPlan | null
  // Assigned account of the bank connection and the first date to import
  bankId?: string | null; bankSince?: string | null
  // Amounts of the loan before a change of the currency
  former?: Former<Pick<LoanPlan, 'payment' | 'extra'> & Pick<Account, 'former'>> | null
}
// Keys and last request of the bank connection. The private key reads the files of the fetch job.
export interface BankLink { publicKey: string; privateKey: JsonWebKey; request: string; type: 'connect' | 'code' | 'fetch' | 'stop'; state: string; since: string; sent: string }
// Annual interest rate in percent, amounts per month in the account currency
export interface LoanPlan { rate: number; payment: number; extra: number }
export interface Group { id: string; name: string; sort: number; hidden?: boolean; deleted?: boolean }
export interface Target {
  type: TargetType; amount: number; currency: string
  // ISO weekday 1-7 for weekly targets
  weekday?: number
  // Due month YYYY-MM of an amount to reach, empty when there is no date
  due?: string
  // Repeat interval in months for by-date targets, 0 for one-time
  every?: number
}
export interface Category {
  id: string; name: string; groupId: string; sort: number; hidden?: boolean; target?: Target | null; note?: string; deleted?: boolean
  // Months YYYY-MM in which the goal asks for no money
  muted?: string[] | null
  // Type in the report on fixed costs
  cost?: Cost | null
}
// State before a change of the account currency. Later changes start from it, so that a way back returns the same amounts.
// It counts only while mark describes the present amounts, which means that nobody has edited them since.
export interface Former<T> { how: 'convert' | 'keep'; mark: string; home: T & { currency: string } }
export interface Booked extends Pick<Tx, 'amount' | 'origAmount' | 'origCurrency' | 'value' | 'former'> { parts?: number[] }
export interface Split { categoryId: string | null; amount: number; memo?: string }
export interface Tx {
  id: string; accountId: string; date: string; amount: number; payee: string; memo?: string
  // INCOME, a category id, or null when no category has been chosen
  categoryId: string | null
  // Id of the counterpart transaction in the other account
  transferId?: string | null
  // Amount and currency at the point of sale when they differ from the account currency
  origAmount?: number | null; origCurrency?: string | null
  // Known value in another currency, exact for the budget as long as the booked amount equals of
  value?: { amount: number; currency: string; of: number } | null
  former?: Former<Booked> | null
  // Note from which the original amount was read
  fx?: string | null
  splits?: Split[] | null
  // Marks an opening balance, which is assignable but is not reported as income
  starting?: boolean
  importKey?: string | null
  // Payee as delivered by the bank, without receipt numbers
  imported?: string | null
  // Entries confirmed as different although they look like duplicates
  apart?: string[]
  // Imported or entered automatically and not yet confirmed
  review?: boolean
  // Bank entry that was recognized in this entry, and the values from before. It counts only while the entry waits for approval.
  matched?: { entry: Partial<Tx>; was: Partial<Tx> } | null
  // Ids of receipt photos, which are stored separately from the records
  photos?: string[] | null
  tags?: string[] | null
  deleted?: boolean
}
// Id has the form YYYY-MM:categoryId, so two devices always address the same record
export interface Assignment { id: string; amount: number; currency: string; deleted?: boolean }
// Exact rules hold the comparable form of a bank name in contains and its readable form in from
export interface Rule { id: string; contains: string; exact?: boolean; from?: string; payee?: string; categoryId?: string | null; sort: number; deleted?: boolean }
export type Repeat = 'once' | 'week' | '2weeks' | 'month' | 'quarter' | 'year'
// Planned transaction. Due dates are derived from the start date and the interval.
export interface Schedule { id: string; accountId: string; amount: number; payee: string; memo?: string; categoryId: string | null; start: string; every: Repeat; deleted?: boolean
  // Day of the month that is kept when start lies in a shorter month
  day?: number | null
  // Currency of the amount when it differs from the account. The booked amount follows from the rate on each date.
  currency?: string | null
  // Set for transfers. A fixed received amount replaces the conversion.
  toAccountId?: string | null; received?: number | null
  former?: Former<Pick<Schedule, 'amount' | 'received' | 'former'>> | null
  tags?: string[] | null
  // Parts are proportions of the booked amount
  splits?: Split[] | null
}
// Part of the report dashboard. Width counts columns of a grid with four columns, height counts rows.
// period replaces span: number of months, 0 for all dates, and the last month when the period does not end today.
export interface Widget { id: string; report: string; part: 'figure' | 'chart' | 'list'; w: number; h: number; span: number; period?: { span: number; to?: string }; view?: string; by?: 'group' | 'category' }
// Type of a category in the report on fixed costs
export type Cost = 'fixed' | 'subscription' | 'variable'
// The record main holds the settings. Records with the id note:YYYY-MM hold the note of a month, the record bank the bank connection
// and records with the id recurring:KEY the type that was selected for a recurring payment before categories had one.
export interface Settings { id: string; currency: string; dashboard?: Widget[] | null; note?: string; link?: BankLink | null; recurring?: Cost | 'ignored' | null; deleted?: boolean }

export interface Data {
  account: Map<string, Account>; group: Map<string, Group>; category: Map<string, Category>
  tx: Map<string, Tx>; assign: Map<string, Assignment>; rule: Map<string, Rule>; schedule: Map<string, Schedule>; settings: Map<string, Settings>
}
export type Kind = keyof Data
export const KINDS: Kind[] = ['account', 'group', 'category', 'tx', 'assign', 'rule', 'schedule', 'settings']
export const INCOME = 'income'
export const emptyData = (): Data => ({ account: new Map(), group: new Map(), category: new Map(), tx: new Map(), assign: new Map(), rule: new Map(), schedule: new Map(), settings: new Map() })
export const live = <T extends { deleted?: boolean }>(m: Map<string, T>): T[] => [...m.values()].filter(x => !x.deleted)
export const bySort = <T extends { sort: number; name?: string }>(a: T, b: T) => a.sort - b.sort || (a.name ?? '').localeCompare(b.name ?? '')
