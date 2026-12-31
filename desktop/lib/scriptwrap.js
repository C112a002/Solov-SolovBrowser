'use strict';

/**
 * 使用者腳本的包裝方式:
 *  - 放進 async 函式,所以腳本裡可以直接用 await,也可以用 return 提早結束
 *  - 每次執行都是獨立的函式作用域,let / const 重複執行不會互相衝突
 *  - 執行階段的例外會被攔截,以特殊前綴字串回傳,讓主程序能把錯誤顯示在擴充功能面板
 *  - 瀏覽器的錯誤頁(chrome-error:)不會執行
 */
const ERR_PREFIX = '__SOLOV_SCRIPT_ERROR__';

function wrapUserCode(code) {
  return (
    '(async () => {\n' +
    'if (location.protocol === "chrome-error:") return;\n' +
    'try {\n' +
    String(code == null ? '' : code) +
    '\n} catch (__solovErr) {\n' +
    '  return ' + JSON.stringify(ERR_PREFIX) +
    ' + (__solovErr && __solovErr.stack ? __solovErr.stack : String(__solovErr));\n' +
    '}\n' +
    '})()'
  );
}

module.exports = { ERR_PREFIX, wrapUserCode };
