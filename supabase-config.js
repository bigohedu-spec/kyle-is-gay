// ⚠️ 請填入你在 Supabase Dashboard 取得的資訊
// 前往 https://supabase.com/ 建立專案
// 在 Project Settings > API 找到 URL 和 anon key

const { createClient } = require('@supabase/supabase-js');

const supabaseUrl = 'https://mlwpsgdwserhzkypyqex.supabase.co';
const supabaseKey = 'sb_publishable_-Ft379HrYdIa3ISRdccsMA_RG2YwEZh';

const supabase = createClient(supabaseUrl, supabaseKey);

module.exports = supabase;
