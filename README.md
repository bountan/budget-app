# Budget

Envelope budgeting for personal use. The app consists of static files on GitHub Pages. All data is stored on the device and, if sync is switched on, encrypted in a separate private GitHub repository.

## Setup

Required: a computer browser, a GitHub account with GitHub Pro and about 15 minutes. Two private repositories are used: `budget-app` for the program and `budget-data` for the encrypted data. `NAME` stands for the GitHub user name.

### 1. Publish the app

1. The private repository `budget-app` contains the finished app in the folder `docs` together with its source code.
2. In the repository, open Settings, then Pages in the left column. Under "Build and deployment", Source: "Deploy from a branch". Branch: `main`, folder: `/docs`. Choose Save.
3. Reload the Pages settings after some minutes. The address appears at the top, normally `https://NAME.github.io/budget-app/`.

If the Pages run fails (red cross in the Actions tab):

- Check in the Code tab that `docs/index.html` and `docs/.nojekyll` exist. The second file switches off GitHub's own page processing. If it is missing, choose "Add file", "Create new file", enter the name `docs/.nojekyll`, add one space as content and commit.
- If both files exist, open the failed run and choose "Re-run jobs". The step with the red cross shows the cause.

The address is publicly reachable even though the repository is private. Visitors see an empty app and no data.

### 2. Prepare sync

1. Open https://github.com/new and create the private repository `budget-data`. It stays empty.
2. Open https://github.com/settings/personal-access-tokens/new (profile picture, Settings, Developer settings, Personal access tokens, Fine-grained tokens, "Generate new token").
3. Token name: `budget`. Expiration: for example one year. Resource owner: the own account.
4. Repository access: "Only select repositories", then select `budget-data` only.
5. Permissions, repository permissions: Contents with access "Read and write". GitHub adds Metadata with read access by itself.
6. Choose "Generate token" and copy it. GitHub shows it only once. It belongs only in the app or a password manager, never in a repository.

After the token expires, the app reports a rejected token. Create a new token and enter it under Settings, Sync, "Enter a new token" on every device. No data is lost.

### 3. Connect the devices

1. Computer: open the address. iPhone: open the address in Safari, choose Share, "Add to Home Screen", then open the app **from the Home Screen**. Safari and the installed app store data separately.
2. On the first device, choose the budget currency and "Start with an empty budget". Then open Settings, Sync, and enter `NAME/budget-data`, the token and a passphrase of at least 12 characters.
3. On every further device, choose "Connect to an existing budget or import from YNAB", then Sync, and enter the same three values. If the device already contains a budget of its own, the app asks whether the budget of the repository replaces it or both are combined.

Settings are at the bottom of the menu: left column on a computer, menu button at the bottom right on a phone.

The passphrase cannot be recovered. If it is lost, the files in `budget-data` are unreadable. The data on connected devices remains usable, and a new data repository can be started from there.

### 4. Data from YNAB

Directly from YNAB:

1. In YNAB, open Account Settings, Developer Settings, and choose "New Token" under "Personal Access Tokens".
2. In the app, open Settings, "Import from YNAB", enter the token and choose "Load budget". The token is used for this import only and is not stored. It can be deleted in YNAB afterwards.
3. Check the overview and import. Goals, notes, scheduled transactions, splits, hidden categories and closed accounts are included. Goals without an equivalent and unusual intervals are listed on the page.
4. The page compares the balance of every account with YNAB at the end.

From an export file:

1. In the YNAB web app, open the menu at the top left and export the plan (older versions: budget). YNAB saves a ZIP file.
2. In the app, open Settings, "Import from YNAB", and select the ZIP file. Unpacking is not needed.
3. Check the overview. Type and currency of every account can be changed before the import. For another currency, choose whether the amounts are converted or already in that currency.
4. "Import into" selects between this budget and a new one. Existing data is only replaced after the switch "Replace the current data" is set. A backup can be saved on the same page.
5. Compare the balances shown at the end with YNAB.

Accounts, category groups, categories, all transactions including transfers, and the budgeted amounts of every month are imported. A YNAB export does not contain goals or scheduled transactions. Repeating transactions can be added afterwards: "Directly from YNAB", then "Only repeating transactions". Accounts and categories are found by name, and existing entries stay unchanged.

### 5. Bank connection

Optional. A scheduled job in `budget-data` fetches booked transactions through Enable Banking and encrypts them for the app. Required: sync is connected, and an active application at Enable Banking with the own accounts linked. Its redirect address is the address of the app including the final slash.

1. In the app, open Settings, "Bank connection" and choose "Copy job file". Choose "New file". GitHub opens `budget-data` with the file name `.github/workflows/bank.yml`. Paste the text and choose "Commit changes".
2. Choose "New secret" and create `ENABLE_BANKING_APP_ID` with the application ID. Create a second secret `ENABLE_BANKING_KEY` with the complete text of the `.pem` file, including the first and last line. Secrets belong only there, never in a file of the repository.
3. In the app, choose the first day of the history and "Connect". After about one minute, "Open the bank" appears. Approve the access with MitID. The browser returns to the app. If another browser opens, it shows a code that is entered in the app.
4. After about another minute, the bank accounts appear. Assign each one to an account of the app and check "Import from".

The approval ends after the period set by the bank, often 90 or 180 days. The app reminds ten days before. "Renew the approval" repeats step 3, the assignment stays.

## Rules of calculation

- Amounts are integers in the smallest unit of the currency. Balances are always calculated from transactions and budgeted amounts.
- Positive category balances move to the next month. Overspending is reset to zero and deducted from the next month's Ready to budget.
- Money budgeted in later months is deducted from the current month, unless income of those months covers it.
- Transactions without category reduce or increase Ready to budget until a category is set.
- Credit cards are ordinary accounts with a negative balance. There are no separate payment categories.
- Each account has its own currency. A transaction is converted at the ECB rate of its date, or of the last working day before it. Balances are valued at the latest rate, past months at the month-end rate. The difference appears as "Exchange rate changes" in Ready to budget, so the envelopes always match the actual value of the accounts.
- Danish kroner, Swiss francs, euros, Swedish and Norwegian kroner, Canadian and US dollars are listed. Any other currency can be entered for a single transaction with "Other". Without an ECB rate, the booked amount has to be entered.
- If a purchase in a foreign currency was booked at a different rate, the booked amount can be entered.
- A change of the account currency keeps every former amount. Later changes are calculated from it, so a way back returns the same amounts, also for transfers, parts, planned transfers and loans. An edited amount becomes the new original. Entries do not change when the budget currency changes.
- After a change of the budget currency, earlier budgeted amounts are converted at the rate of the first day of their month.
- Money age: first-in first-out, average of the last ten outflows.
- Recurring and planned transactions, including transfers, splits and foreign currencies, appear under "Planned" at the top of the transaction list. They are entered on their date, marked for review, when the app is opened. Foreign amounts use the rate of that date. Without a rate from the last six days, the entry waits until rates have been updated.
- "Reconcile" compares the entries up to today with the balance shown by the bank. A difference is entered as "Balance adjustment" in the selected category.
- Loan plan: monthly interest on the remaining debt, constant rate and payment. The interest itself is entered with a button, not automatically.

## Import

- CSV with column assignment per account, OFX, QFX, QIF, CAMT.053.
- An existing entry with the same amount is completed instead of duplicated: with a similar payee or an unambiguous case within seven days, otherwise within three days. Rows that were imported before are skipped, deleted ones too unless selected otherwise.
- A completed entry keeps its date, payee, category, memo, tags and splits. Only an estimated amount in a foreign currency is replaced by the booked one (up to 5 percent difference, with the same foreign amount or a similar payee).
- If the history is older than the opening balance, the opening balance can be adjusted so that today's balance stays the same.

## Bank transactions

- The job runs three times a day and after a request from the app. Banks allow about four fetches per day. GitHub can start scheduled jobs late.
- Only booked transactions are imported. They are marked for review, with the category of a payee rule or the last category of the payee. Under "To review", each entry can be approved, edited or rejected. A rejected entry is not imported again. A bank entry that is recognized in an existing one is joined with it and waits for approval too. "Separate" makes two entries of it.
- Every device imports the same delivery with the same identifiers, so nothing is doubled. Deleted entries do not return.
- Opposite amounts of the same day in two connected budget accounts are joined as a transfer if there is only one candidate on each side.
- "Reconcile" starts with the booked balance delivered by the bank.
- "Disconnect the bank" withdraws the approval and deletes the current files. Earlier encrypted versions stay in the history of `budget-data`.

## Payee names and duplicates

- Bank texts are shortened: "Cafe, City Notanr 12345" becomes "Cafe". The memo contains further information of the bank and stays empty when it would only repeat the payee.
- Renaming the payee of a bank transaction applies to other waiting entries with the same bank name and to all later ones. The switch "Always use this name" limits the change to one entry. Settings, "Payee names and rules" lists these rules and accepts own ones.
- "Possible duplicates" above a transaction list shows pairs of a bank entry and an entered one with the same account and amount and close dates. They can be joined or kept.
- A YNAB import compares existing bank entries with the YNAB data. Equal ones are joined, the others are added, and the bank connection continues with the assigned YNAB account.
- Several transactions: check boxes on a computer (Shift selects a range, Ctrl or Cmd a single entry), "Select" on a phone.

## New versions

An open app checks for a new version when it is resumed and every ten minutes. It reloads by itself once nothing is being entered. Settings shows the date of the running version and "Reload app".

## Hidden amounts

The eye in the menu and at the top of the settings hides all amounts on this device. A sign stands in their place on every page, in charts and in fields until they are selected. Percentages, durations and exchange rates stay visible. Exports and backups always contain the amounts. The sign is a font with one character, made by `tools/conceal-font.py`.

## Reports

- "Reports" opens with the dashboard: three key figures and widgets. The list at the top leads to the single reports. Widgets can be added, moved, resized and removed. Every device has its own layout.
- Reports cover 6, 12 or 24 months or all dates. The arrows move the period. Spending trends, spending by category and net worth can be limited to categories or accounts.
- "Runway" is the money in the budget accounts (without tracking accounts) divided by the average spending of the up to twelve full months before. The curve shows it for the end of each month up to the present one.
- "Fixed costs" divides the spending by category. Each category is set to fixed, subscription or variable there, and the selection is synced. Until then the type follows from the payments of the last twelve full months: mostly regular payments, or nearly the same total every month, count as fixed. Averages are taken over full months, without the current one.
- "Currency rates" shows the daily ECB rate of every currency in the budget as a line, in the budget currency, for 1 month to 5 years, all dates or a custom period. The currency list sets which currencies are shown, separately on every device. Another target currency can be selected, and the button beside it swaps both directions. Every visit starts with the budget currency. These rates are loaded when the report opens and are not stored. Periods above about two years use weekly rates.
- "What changed" compares one month with the average of the 6 months before or with the same month of the previous year. Fixed costs and subscriptions are compared with their expected amount. Differences below 0.5 percent of the spending are left out.
- "Goal progress" shows the month in which each goal with an amount to reach is complete, based on the average amount budgeted in the last 3 full months.

## Currency of an account

- YNAB has one currency for all accounts. During the import, or later under "Account options", an account can move to another currency.
- "Convert": the amounts are converted at the ECB rate of each date. The former amount stays as original amount, so that categories keep their values. The new balance can differ from the bank, because the bank used other rates. "Reconcile" enters the difference.
- "Already in": the numbers stay and only the currency changes.
- The currency is fixed while the account is connected to the bank.

## Several budgets

- The name at the top of the menu opens the list of budgets. Every budget has its own accounts, categories, rules, tags and currency. Name and existence of the budgets are synced.
- The sync connection, the bank connection and the exchange rates are shared. Every budget assigns the bank accounts for itself and imports when it is open. The regular deliveries contain the last 85 days.
- Deleting a budget removes it from all devices and its current files from `budget-data`. Earlier encrypted versions stay in the history there.
- The files of the first budget are in `data` and `photos`, those of further ones in `budgets/ID`.

## Tags and deleted accounts

- Every #word in the memo of a transaction is a tag, for example #trip2026. Tags in use are suggested after typing #. Several selected transactions can be tagged at once. They can be searched, filtered, exported and evaluated in the report "By tag". Settings, "Tags" renames and deletes them. A YNAB import reads #words from the memos as tags and ignores flags. For entries that already exist, Settings, "Tags" offers the same.
- A closed account can be deleted under "Account options". Its transactions are deleted as well, also in past months. The other side of a transfer stays as an ordinary entry under "Ready to budget".

## Export and receipts

- Transactions can be saved as a CSV file from every transaction list. Search and filter apply to the export.
- Settings, Backup, "Save Excel file" writes the complete budget as a workbook: transactions, budget per month and category, months, categories with goals, accounts, planned transactions, payee rules and exchange rates.
- Both exports contain the account amount, the original amount, the amount in the budget currency, the exchange rate used and its source: the day of the ECB publication, or "Stored amounts" when both amounts were entered.
- Receipt photos are reduced to at most 1600 pixels. They are stored on the device and, encrypted, in the folder `photos` of the data repository. Other devices load a photo when it is opened. Removed photos stay in the data repository.

## App lock

Settings, "App lock" asks for a code when the app is opened, optionally with Face ID or fingerprint. The lock applies to one device. It hides the content and does not encrypt the stored data. A forgotten code cannot be recovered: the website data of the app has to be deleted in the browser settings, which also removes the budget from that device. It returns after connecting sync again or from a backup file.

## Appearance

Settings contain light and dark appearance, one color scheme for side bar, buttons and links, background and app icon, separately for each device. An app that is already on the iPhone Home Screen keeps its icon. Settings, "App icon" describes how to install it again with another icon. If sync is connected, the link shown there carries repository and token, encrypted with the sync key, so the new app asks only for the passphrase. The link is valid for one day. The part with the connection stands after # and is not sent with the first request; for the installation it is kept in a cookie for at most one day, still encrypted.

## Sync timing

Changes are sent about 8 seconds after an edit, and at once when the app moves to the background. An open app looks for changes of other devices every 10 seconds. The menu shows whether all changes have been sent. If the app is closed earlier or the device is offline, the changes stay on the device and are sent at the next start. A connection that does not answer is given up after about 30 seconds and tried again.

## Security and privacy

- Sync files are encrypted with AES-256-GCM. The key is derived from the passphrase with PBKDF2 (600 000 rounds). GitHub sees file names with months, file sizes and times.
- Data on the device is not encrypted by the app. The device lock protects it.
- The import from YNAB sends the token directly from the browser to api.ynab.com. Data is only read there.
- Exchange rates are requested from frankfurter.dev. The request contains currency codes and dates, no amounts.
- Bank transactions pass through Enable Banking and the GitHub job. The job encrypts them with a public key (RSA-OAEP, AES-256-GCM) before they are stored. The private key is part of the synced encrypted data. The job does not know the passphrase, and its log contains only numbers of accounts and transactions. Unencrypted in `budget-data`: technical identifiers of accounts and session, the end of the approval, the time of the last fetch and error messages.
- The data repository keeps every earlier version. A backup file can be saved under Settings, Backup.
- Exchange rates are stored on every device, in the backup file and, encrypted, in `rates.bin` of the data repository. Earlier conversions therefore stay the same without the rate service.

## Automatic backup

- The first exchange of every week (from Monday) copies the encrypted files of all budgets to `backups/DATE` in `budget-data`. Each copy is kept for 12 weeks. After that, the last copy of each month stays without limit. A week in which no device opens the app has no copy, and no changes either.
- Settings, Backup lists the copies. A budget, also a deleted one, can be opened as a new budget, restored in place or saved as a file.
- Receipt photos are not copied. They stay in their own folder until the budget is deleted.
- The copies need the same repository and passphrase as the data. A backup file outside GitHub additionally protects against the loss of either.

## Recovery without the app

The program `tools/decrypt.mjs` in this repository reads the data repository without the app and without network access. Required: Node.js 20 or later, a copy of `budget-data` (on GitHub: Code, Download ZIP, then unpack) and the passphrase.

1. Run `node tools/decrypt.mjs FOLDER` with the unpacked folder. `node tools/decrypt.mjs FOLDER 2027-01-04` reads the automatic backup of that date.
2. One readable JSON file per budget is written to the current folder. It has the format of the backup file and can be restored in the app under Settings, Backup.

The files are not encrypted any more after this step.

## Update

An update is a commit to the branch `main` of `budget-app`. After the run in the Actions tab is green, reload the app. An older version can appear for up to about ten minutes. The data is not part of this repository and is not affected.

## Development

`docs` is the finished build. The other files are the source code. With Node.js 22 or later: `npm install`, `npm run dev`, `npm test`, `npm run build`, `node tests/browser.ts`, `node tests/features.ts`, `node tests/bankrun.ts`, `node tests/budgets.ts`, `node tests/panel.ts`, `node tests/link.ts`, `node tests/amounts.ts`, `node tests/review.ts`. The job file is `src/bank.yml`. Sync can be moved to another service by implementing the interface `Remote` in `src/data/remote.ts`.
