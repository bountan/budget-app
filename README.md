# Budget

Envelope budgeting for personal use. The app consists of static files on GitHub Pages. All data is stored on the device and, if sync is switched on, encrypted in a separate private GitHub repository.

## Setup

Required: a computer browser, a GitHub account with GitHub Pro and about 15 minutes. Two private repositories are used: `budget-app` for the program and `budget-data` for the encrypted data. `NAME` stands for the GitHub user name.

### 1. Publish the app

1. Unpack `budget-app.zip`. The result is a folder `budget-app` that contains `docs`, `README.md` and `source.zip`.
2. Open https://github.com/new. Repository name: `budget-app`. Visibility: Private. Leave README, .gitignore and license switched off. Choose "Create repository".
3. On the page of the empty repository, choose the link "uploading an existing file".
4. Open the unpacked folder `budget-app`, select everything **inside** it and drag it into the browser window. Wait until all files are listed, then choose "Commit changes".
5. Check: the start page of the repository lists `docs` directly. If it lists only a folder `budget-app`, the outer folder was uploaded: delete the repository and repeat from step 2.
6. In the repository, open Settings, then Pages in the left column. Under "Build and deployment", Source: "Deploy from a branch". Branch: `main`, folder: `/docs`. Choose Save.
7. Reload the Pages settings after some minutes. The address appears at the top, normally `https://NAME.github.io/budget-app/`.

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

1. In the YNAB web app, open the menu at the top left and export the plan (older versions: budget). YNAB saves a ZIP file.
2. In the app, open Settings, "Import from YNAB", and select the ZIP file. Unpacking is not needed.
3. Check the overview. Type and currency of every account can be changed before the import. YNAB exports all amounts in one currency, so another currency is correct only for accounts whose amounts were typed into YNAB in that currency.
4. Existing data is only replaced after the switch "Replace the current data" is set. A backup can be saved on the same page.
5. Compare the balances shown at the end with YNAB.

Accounts, category groups, categories, all transactions including transfers, and the budgeted amounts of every month are imported. A YNAB export does not contain goals or scheduled transactions.

## Rules of calculation

- Amounts are integers in the smallest unit of the currency. Balances are always calculated from transactions and budgeted amounts.
- Positive category balances move to the next month. Overspending is reset to zero and deducted from the next month's Ready to budget.
- Money budgeted in later months is deducted from the current month, unless income of those months covers it.
- Transactions without category reduce or increase Ready to budget until a category is set.
- Credit cards are ordinary accounts with a negative balance. There are no separate payment categories.
- Each account has its own currency. A transaction is converted at the ECB rate of its date, or of the last working day before it. Balances are valued at the latest rate, past months at the month-end rate. The difference appears as "Exchange rate changes" in Ready to budget, so the envelopes always match the actual value of the accounts.
- Danish kroner, Swiss francs, euros, Swedish and Norwegian kroner, Canadian and US dollars are listed. Any other currency can be entered for a single transaction with "Other". Without an ECB rate, the booked amount has to be entered.
- If a purchase in a foreign currency was booked at a different rate, the booked amount can be entered.
- After a change of the budget currency, earlier budgeted amounts are converted at the rate of the first day of their month.
- Money age: first-in first-out, average of the last ten outflows.
- Recurring and planned transactions, including transfers, splits and foreign currencies, appear in the calendar. They are entered on their date, marked for review, when the app is opened. Foreign amounts use the rate of that date. Without a rate from the last six days, the entry waits until rates have been updated.
- A balance check compares the entries up to today with the balance shown by the bank. A difference is entered as "Balance adjustment" in the selected category.
- Loan plan: monthly interest on the remaining debt, constant rate and payment. The interest itself is entered with a button, not automatically.

## Import

- CSV with column assignment per account, OFX, QFX, QIF, CAMT.053.
- An existing entry with the same amount within seven days is completed instead of duplicated. Rows that were imported before are skipped, deleted ones too unless selected otherwise.
- If the history is older than the opening balance, the opening balance can be adjusted so that today's balance stays the same.

## Export and receipts

- Transactions can be saved as a CSV file from every transaction list. Search and filter apply to the export.
- Receipt photos are reduced to at most 1600 pixels. They are stored on the device and, encrypted, in the folder `photos` of the data repository. Other devices load a photo when it is opened. Removed photos stay in the data repository.

## App lock

Settings, "App lock" asks for a code when the app is opened, optionally with Face ID or fingerprint. The lock applies to one device. It hides the content and does not encrypt the stored data. A forgotten code cannot be recovered: the website data of the app has to be deleted in the browser settings, which also removes the budget from that device. It returns after connecting sync again or from a backup file.

## Appearance

Settings contain light and dark appearance, color scheme and app icon, separately for each device. An app that is already on the iPhone Home Screen keeps its icon. Settings, "App icon" describes how to install it again with another icon without losing data.

## Sync timing

Changes are sent about 8 seconds after an edit, and at once when the app moves to the background. An open app looks for changes of other devices every 10 seconds. The menu shows whether all changes have been sent. If the app is closed earlier or the device is offline, the changes stay on the device and are sent at the next start. A connection that does not answer is given up after about 30 seconds and tried again.

## Security and privacy

- Sync files are encrypted with AES-256-GCM. The key is derived from the passphrase with PBKDF2 (600 000 rounds). GitHub sees file names with months, file sizes and times.
- Data on the device is not encrypted by the app. The device lock protects it.
- Exchange rates are requested from frankfurter.dev. The request contains currency codes and dates, no amounts.
- The data repository keeps every earlier version. A backup file can be saved under Settings, Backup.

## Update

1. Unpack the new package.
2. Open `budget-app` on GitHub, choose "Add file", "Upload files", and drag everything **inside** the unpacked folder into the window, as in step 1 of the setup. Files with the same name are replaced.
3. Choose "Commit changes" and wait until the run in the Actions tab is green. Then reload the app. An older version can appear for up to about ten minutes.

The data is not part of these files and is not affected. Old files in `docs/assets` can stay. The folders `src`, `tests` and `public` of the first version are no longer used and can stay or be deleted.

## Development

`docs` is the finished build. The other files are the source code. With Node.js 22 or later: `npm install`, `npm run dev`, `npm test`, `npm run build`, `node tests/browser.ts`, `node tests/features.ts`. Sync can be moved to another service by implementing the interface `Remote` in `src/data/remote.ts`.
