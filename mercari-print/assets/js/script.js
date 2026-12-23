console.log('script.js が読み込まれました');

// 開発モードフラグ
const isDevelopment = false;  // 開発中はtrue（ダイアログを表示しない）、本番環境ではfalseに変更

// 開発モード時のダミーデータ読み込み
if (isDevelopment) {
    fetch('csv/dummy_data.csv')
        .then(response => response.text())
        .then(text => {
            const orders = parseCSV(text);
            updateDataTable(orders);
        })
        .catch(error => console.error('ダミーデータの読み込みに失敗しました:', error));
}

function detectEncoding(arrayBuffer) {
    const uint8Array = new Uint8Array(arrayBuffer);
    
    // UTF-8のBOMをチェック
    if (uint8Array[0] === 0xEF && uint8Array[1] === 0xBB && uint8Array[2] === 0xBF) {
        return 'utf-8'; // UTF-8 BOMがある場合
    }

    // UTF-8のバイトパターンをチェック
    let isValidUtf8 = true;
    for (let i = 0; i < uint8Array.length; i++) {
        if (uint8Array[i] > 0x7F) { // 1バイト目が0x80以上の場合
            if (i + 1 < uint8Array.length && (uint8Array[i] & 0xE0) === 0xC0) {
                // 2バイトUTF-8の先頭バイト
                i++;
            } else if (i + 2 < uint8Array.length && (uint8Array[i] & 0xF0) === 0xE0) {
                // 3バイトUTF-8の先頭バイト
                i += 2;
            } else {
                isValidUtf8 = false;
                break;
            }
        }
    }
    if (isValidUtf8) {
        return 'utf-8'; // 有効なUTF-8
    }

    // Shift_JISの判別（簡易的な方法）
    for (let i = 0; i < uint8Array.length; i++) {
        if (uint8Array[i] >= 0x80) {
            return 'shift_jis'; // 80以上のバイトがあればShift_JISと判断
        }
    }

    return 'utf-8'; // デフォルトはUTF-8
}

function processCSV() {
    const fileInput = document.getElementById('csvFile');
    const file = fileInput.files[0];
    
    if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
            const arrayBuffer = e.target.result;
            const encoding = detectEncoding(arrayBuffer); // エンコーディングを判別
            let text;

            // 判別したエンコーディングに基づいてデコード
            if (encoding === 'utf-8') {
                const decoder = new TextDecoder('utf-8');
                text = decoder.decode(arrayBuffer);
                // BOMがある場合は最初の3バイトをスキップ
                if (text.startsWith('\uFEFF')) {
                    text = text.slice(1);
                }
            } else if (encoding === 'shift_jis') {
                const decoder = new TextDecoder('shift_jis');
                text = decoder.decode(arrayBuffer);
            } else {
                console.error('サポートされていないエンコーディングです:', encoding);
                return;
            }
            
            const orders = parseCSV(text);
            updateDataTable(orders);
            // 計測は成功した事実だけ。件数・ファイル名・注文の中身は送らない
            if (orders.length > 0 && typeof gtag === 'function') gtag('event', 'csv_loaded');
        };
        reader.readAsArrayBuffer(file); // ArrayBufferとして読み込む
    } else {
        console.error('ファイルが選択されていません');
    }
}

// RFC 4180 相当の最小CSVパーサー。引用符内のカンマ・改行・"" と CRLF に対応する。
// 以前の split(',') は引用符内カンマで列がずれ（氏名に部屋番号が入る）、
// CRLF では最終列名に \r が付いて氏名列を見失い例外で止まっていた（tests/parse-csv.test.js）。
function parseCSVRows(csvText) {
    const rows = [];
    let row = [], field = '', inQuotes = false;
    for (let i = 0; i < csvText.length; i++) {
        const c = csvText[i];
        if (inQuotes) {
            if (c === '"') {
                if (csvText[i + 1] === '"') { field += '"'; i++; }
                else inQuotes = false;
            } else field += c;
        } else if (c === '"' && field === '') {
            inQuotes = true;
        } else if (c === ',') {
            row.push(field); field = '';
        } else if (c === '\n' || c === '\r') {
            if (c === '\r' && csvText[i + 1] === '\n') i++;
            row.push(field); field = '';
            rows.push(row); row = [];
        } else field += c;
    }
    if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
    return rows.filter(r => r.some(v => v.trim() !== ''));
}

function parseCSV(csvText) {
    const rows = parseCSVRows(csvText);
    if (rows.length === 0) return [];
    const headers = rows[0].map(h => h.trim());
    const idx = {};
    ['order_id', 'shipping_postal_code', 'shipping_state', 'shipping_city',
     'shipping_address_1', 'shipping_address_2', 'shipping_name']
        .forEach(h => { idx[h] = headers.indexOf(h); });
    const cell = (row, h) => (idx[h] >= 0 && row[idx[h]] != null) ? row[idx[h]] : '';

    return rows.slice(1).map(row => ({
        orderId: cell(row, 'order_id'),
        postalCode: cell(row, 'shipping_postal_code'),
        address: ['shipping_state', 'shipping_city', 'shipping_address_1', 'shipping_address_2']
            .map(h => cell(row, h)).filter(Boolean).join(''),
        name: cell(row, 'shipping_name')
    }));
}

function formatPostalCode(code) {
    // 数字以外を除去し、3桁-4桁の形式にフォーマット
    const cleaned = code.replace(/[^\d]/g, '');
    if (cleaned.length === 7) {
        return cleaned.slice(0, 3) + '-' + cleaned.slice(3);
    }
    return code;
}

function updateDataTable(orders) {
    const tableBody = document.getElementById('dataTable');
    tableBody.innerHTML = '';
    
    orders.forEach((order, index) => {
        const row = document.createElement('tr');
        const checkboxCell = document.createElement('td');
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'order-checkbox';
        checkbox.dataset.index = index;
        checkboxCell.style.textAlign = 'center';
        checkboxCell.appendChild(checkbox);

        row.appendChild(checkboxCell);
        row.innerHTML += `
            <td>${order.orderId}</td>
            <td>${formatPostalCode(order.postalCode)}</td>
            <td>${order.address}</td>
            <td>${order.name}</td>
        `;
        tableBody.appendChild(row);
    });
    
    window.orderData = orders;
}

function toggleAllCheckboxes() {
    const selectAll = document.getElementById('selectAll');
    const checkboxes = document.querySelectorAll('.order-checkbox');
    checkboxes.forEach(checkbox => {
        checkbox.checked = selectAll.checked;
    });
}

function createEnvelopePreview(order) {
    const senderInfo = getSenderInfo();
    if (!senderInfo) return null;

    const envelope = document.createElement('div');
    envelope.className = 'envelope-preview';
    envelope.innerHTML = `
        <div class="address-section">
            <div class="recipient-address">
                <p id="recipientPostal">〒 ${formatPostalCode(order.postalCode)}</p>
                <p id="recipientAddress">${order.address}</p>
                <p id="recipientName">${order.name} 様</p>
            </div>
            <div class="sender-address">
                <p id="senderOrganization">${senderInfo.organization}</p>
                <p id="senderName">${senderInfo.name}</p>
                <p id="senderPostal">〒 ${formatPostalCode(senderInfo.postalCode)}</p>
                <p id="senderAddress">${senderInfo.address}</p>
                <p id="senderWebsite">${senderInfo.website}</p>
            </div>
        </div>
    `;
    return envelope;
}

async function printSelectedLabels() {
    const checkboxes = document.querySelectorAll('.order-checkbox:checked');
    if (checkboxes.length === 0) {
        alert('印刷する宛名ラベルを選択してください。');
        return;
    }

    const printArea = document.getElementById('printArea');
    printArea.innerHTML = '';

    checkboxes.forEach(checkbox => {
        const index = parseInt(checkbox.dataset.index);
        const order = window.orderData[index];
        const envelope = createEnvelopePreview(order);
        printArea.appendChild(envelope);
    });

    if (!isDevelopment) {
        const confirmed = confirm(
            `選択された ${checkboxes.length} 件の宛名ラベルを印刷します。\n\n` +
            '印刷設定を確認してください：\n' +
            '1. 用紙サイズ：A4\n' +
            '2. 印刷の向き：縦\n' +
            '3. 倍率：100%（実際のサイズ）\n' +
            '4. 余白：なし\n\n' +
            '印刷を続けますか？'
        );
        
        if (!confirmed) return;
    }

    if (typeof gtag === 'function') gtag('event', 'print_requested');
    window.print();
}

// 送り主情報を直接フォームから取得
function getSenderInfo() {
    const organization = document.getElementById('organization').value;
    const name = document.getElementById('name').value;
    const postalCode = document.getElementById('postalCode').value;
    const address = document.getElementById('address').value;
    const website = document.getElementById('website').value;

    if (!organization || !name || !postalCode || !address) {
        alert('送り主情報を入力してください。\n\n必須項目：\n- 店舗名・組織名\n- お名前\n- 郵便番号\n- 住所');
        return null;
    }

    return {
        organization,
        name,
        postalCode,
        address,
        website
    };
}

// LocalStorageから前回の入力値を読み込む
function loadSenderInfo() {
    try {
        const savedInfo = localStorage.getItem('senderInfo');
        if (savedInfo) {
            const senderInfo = JSON.parse(savedInfo);
            document.getElementById('organization').value = senderInfo.organization || '';
            document.getElementById('name').value = senderInfo.name || '';
            document.getElementById('postalCode').value = senderInfo.postalCode || '';
            document.getElementById('address').value = senderInfo.address || '';
            document.getElementById('website').value = senderInfo.website || '';
        }
    } catch (error) {
        console.error('送り主情報の読み込みに失敗しました:', error);
    }
}

// フォームの値が変更されたら自動保存
function setupAutoSave() {
    const inputs = document.querySelectorAll('.sender-form input');
    inputs.forEach(input => {
        input.addEventListener('change', () => {
            const senderInfo = {
                organization: document.getElementById('organization').value,
                name: document.getElementById('name').value,
                postalCode: document.getElementById('postalCode').value,
                address: document.getElementById('address').value,
                website: document.getElementById('website').value
            };
            localStorage.setItem('senderInfo', JSON.stringify(senderInfo));
        });
    });
}

// 初期設定
document.addEventListener('DOMContentLoaded', () => {
    loadSenderInfo();
    setupAutoSave();
});

// 送り主情報CSVのパース。購入者側と同じ parseCSVRows を使う。
// 以前の split('\n') / split(',') は CRLF で最終ヘッダーに \r が付いて形式エラーになり、
// 引用符内カンマ・改行で列がずれ、短い行では undefined.replace で例外になっていた。
function parseSenderCSV(csvText) {
    const rows = parseCSVRows(csvText);
    if (rows.length < 2) return null;
    const headers = rows[0].map(h => h.trim());
    const requiredHeaders = ['organization', 'name', 'postal_code', 'address', 'website'];
    if (!requiredHeaders.every(header => headers.includes(header))) return null;
    const data = rows[1];
    const cell = (header) => {
        const v = data[headers.indexOf(header)];
        return v == null ? '' : v.trim();
    };
    return {
        organization: cell('organization'),
        name: cell('name'),
        postalCode: cell('postal_code'),
        address: cell('address'),
        website: cell('website')
    };
}

// 送り主情報CSVの処理
function processSenderCSV() {
    const fileInput = document.getElementById('senderCsvFile');
    const file = fileInput.files[0];

    if (file) {
        const reader = new FileReader();
        reader.onload = function(e) {
            const sender = parseSenderCSV(e.target.result);

            if (!sender) {
                alert('CSVファイルの形式が正しくありません。テンプレートファイルを使用してください。');
                return;
            }

            // フォームに値を設定
            document.getElementById('organization').value = sender.organization;
            document.getElementById('name').value = sender.name;
            document.getElementById('postalCode').value = sender.postalCode;
            document.getElementById('address').value = sender.address;
            document.getElementById('website').value = sender.website;
            
            // LocalStorageに保存
            const senderInfo = {
                organization: document.getElementById('organization').value,
                name: document.getElementById('name').value,
                postalCode: document.getElementById('postalCode').value,
                address: document.getElementById('address').value,
                website: document.getElementById('website').value
            };
            localStorage.setItem('senderInfo', JSON.stringify(senderInfo));
            
            alert('送り主情報を読み込みました。');
        };
        reader.readAsText(file);
    }
}
