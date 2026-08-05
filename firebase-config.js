// ⚠️ 請填入你在 Firebase Console 取得的代碼
// 前往 https://console.firebase.google.com/ 建立專案
// 選擇 Web 專案 (</>)，並複製 firebaseConfig 的內容貼到下面

const firebaseConfig = {
  apiKey: "你的_API_KEY",
  authDomain: "你的_AUTH_DOMAIN",
  projectId: "你的_PROJECT_ID",
  storageBucket: "你的_STORAGE_BUCKET",
  messagingSenderId: "你的_MESSAGING_SENDER_ID",
  appId: "你的_APP_ID"
};

// 初始化 Firebase
const app = firebase.initializeApp(firebaseConfig);
const db = firebase.firestore();
