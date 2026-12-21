const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
    selectBackupFolder: () => ipcRenderer.invoke('select-backup-folder'),
    writeLocalDB: (folderPath, dataObj) => ipcRenderer.invoke('write-local-db', folderPath, dataObj),
    readLocalDB: (folderPath) => ipcRenderer.invoke('read-local-db', folderPath),
    saveLocalSlip: (folderPath, fileName, base64Data) => ipcRenderer.invoke('save-local-slip', folderPath, fileName, base64Data),

    sqlInitAndSync: (folderPath, seedData) => ipcRenderer.invoke('sql-init-and-sync', folderPath, seedData),
    sqlSearchCustomers: (folderPath, query) => ipcRenderer.invoke('sql-search-customers', folderPath, query),
    sqlUpsertCustomer: (folderPath, custObj) => ipcRenderer.invoke('sql-upsert-customer', folderPath, custObj),
    sqlSaveBill: (folderPath, headerObj, detailsArr) => ipcRenderer.invoke('sql-save-bill', folderPath, headerObj, detailsArr),
    sqlGetBillByNo: (folderPath, billNo) => ipcRenderer.invoke('sql-get-bill-by-no', folderPath, billNo),
    sqlListCustomBills: (folderPath) => ipcRenderer.invoke('sql-list-custom-bills', folderPath),
    sqlImportCustomersBulk: (folderPath, customersArr) => ipcRenderer.invoke('sql-import-customers-bulk', folderPath, customersArr),
    sqlDeleteCustomer: (folderPath, cusIdOrName) => ipcRenderer.invoke('sql-delete-customer', folderPath, cusIdOrName),
    sqlSyncUsers: (folderPath, usersArr) => ipcRenderer.invoke('sql-sync-users', folderPath, usersArr),
    sqlOfflineLogin: (folderPath, loginInput, passwordHash) => ipcRenderer.invoke('sql-offline-login', folderPath, loginInput, passwordHash),
    silentPrintBill: (billPayload) => ipcRenderer.invoke('silent-print-bill', billPayload),
    printCurrentWindow: () => ipcRenderer.invoke('print-current-window')
});
