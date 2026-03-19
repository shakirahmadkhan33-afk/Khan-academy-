import { useState, useEffect, FormEvent } from 'react';
import { 
  onAuthStateChanged, 
  signInWithPopup, 
  signOut, 
  User 
} from 'firebase/auth';
import { 
  collection, 
  addDoc, 
  updateDoc,
  deleteDoc, 
  doc, 
  onSnapshot, 
  query, 
  where, 
  orderBy, 
  serverTimestamp,
  Timestamp,
  increment,
  getDocFromServer
} from 'firebase/firestore';
import { auth, db, googleProvider } from './firebase';
import { 
  LogOut, 
  Plus, 
  Trash2, 
  Layout, 
  Loader2,
  AlertCircle,
  Search,
  UserPlus,
  ArrowRight,
  Globe
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

// --- Error Handling ---
enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData.map(provider => ({
        providerId: provider.providerId,
        displayName: provider.displayName,
        email: provider.email,
        photoUrl: provider.photoURL
      })) || []
    },
    operationType,
    path
  }
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// --- Types ---
interface Customer {
  id: string;
  name: string;
  balance: number;
  createdAt: Timestamp;
}

interface Transaction {
  id: string;
  amount: number;
  type: 'gave' | 'received';
  note?: string;
  date: Timestamp;
}

type Screen = 'language' | 'home' | 'add_customer' | 'customer_details';

// --- Components ---
function ErrorBoundary({ error, onReset }: { error: string, onReset: () => void }) {
  let displayMessage = "ایک غیر متوقع غلطی پیش آگئی۔";
  try {
    const parsed = JSON.parse(error);
    if (parsed.error.includes("Missing or insufficient permissions")) {
      displayMessage = "آپ کو اس عمل کی اجازت نہیں ہے۔ براہ کرم اپنی رسائی کی جانچ کریں۔";
    } else {
      displayMessage = parsed.error;
    }
  } catch {
    displayMessage = error;
  }

  return (
    <div className="fixed inset-0 bg-black/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" dir="rtl">
      <div className="bg-white rounded-2xl p-6 max-w-md w-full shadow-2xl border border-red-100">
        <div className="flex items-center gap-3 text-red-600 mb-4">
          <AlertCircle className="w-6 h-6" />
          <h3 className="text-xl font-bold">ایپلی کیشن کی غلطی</h3>
        </div>
        <p className="text-gray-600 mb-6 leading-relaxed">{displayMessage}</p>
        <button 
          onClick={onReset}
          className="w-full py-3 bg-red-600 hover:bg-red-700 text-white rounded-xl font-medium transition-colors"
        >
          ٹھیک ہے
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [appError, setAppError] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [currentScreen, setCurrentScreen] = useState<Screen>('language');
  const [selectedLanguage, setSelectedLanguage] = useState('اردو');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  
  // Keep selectedCustomer in sync with real-time customers list
  useEffect(() => {
    if (selectedCustomer) {
      const updated = customers.find(c => c.id === selectedCustomer.id);
      if (updated && (updated.balance !== selectedCustomer.balance || updated.name !== selectedCustomer.name)) {
        setSelectedCustomer(updated);
      }
    }
  }, [customers, selectedCustomer]);
  
  // Form states
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerBalance, setNewCustomerBalance] = useState('');
  const [transactionAmount, setTransactionAmount] = useState('');
  const [transactionNote, setTransactionNote] = useState('');

  const languages = ["اردو", "انگلش", "پشتو", "سندھی", "بلوچی", "پنجابی"];

  // --- Auth & Connection Test ---
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setLoading(false);
    });

    async function testConnection() {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if(error instanceof Error && error.message.includes('the client is offline')) {
          console.error("Please check your Firebase configuration. The client is offline.");
        }
      }
    }
    testConnection();

    return () => unsubscribe();
  }, []);

  // --- Real-time Customers ---
  useEffect(() => {
    if (!user || currentScreen === 'language') {
      setCustomers([]);
      return;
    }

    const q = query(
      collection(db, `users/${user.uid}/customers`),
      orderBy('createdAt', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const customerList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Customer[];
      setCustomers(customerList);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/customers`);
    });

    return () => unsubscribe();
  }, [user, currentScreen]);

  // --- Real-time Transactions ---
  useEffect(() => {
    if (!user || !selectedCustomer || currentScreen !== 'customer_details') {
      setTransactions([]);
      return;
    }

    const q = query(
      collection(db, `users/${user.uid}/customers/${selectedCustomer.id}/transactions`),
      orderBy('date', 'desc')
    );

    const unsubscribe = onSnapshot(q, (snapshot) => {
      const transactionList = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Transaction[];
      setTransactions(transactionList);
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, `users/${user.uid}/customers/${selectedCustomer.id}/transactions`);
    });

    return () => unsubscribe();
  }, [user, selectedCustomer, currentScreen]);

  const filteredCustomers = customers.filter(customer => 
    customer.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // --- Actions ---
  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      setCurrentScreen('home');
    } catch (error) {
      console.error('Sign in error:', error);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      setCurrentScreen('language');
    } catch (error) {
      console.error('Sign out error:', error);
    }
  };

  const addCustomer = async (e: FormEvent) => {
    e.preventDefault();
    if (!newCustomerName.trim() || !user) return;

    setIsAdding(true);
    try {
      const initialBalance = parseFloat(newCustomerBalance) || 0;
      const customerRef = await addDoc(collection(db, `users/${user.uid}/customers`), {
        name: newCustomerName.trim(),
        balance: initialBalance,
        createdAt: serverTimestamp()
      });

      // If there's an initial balance, record it as a transaction to maintain the sum(got) - sum(gave) formula
      if (initialBalance !== 0) {
        await addDoc(collection(db, `users/${user.uid}/customers/${customerRef.id}/transactions`), {
          amount: Math.abs(initialBalance),
          type: initialBalance > 0 ? 'received' : 'gave',
          note: 'ابتدائی بقایا (Initial Balance)',
          date: serverTimestamp()
        });
      }

      setNewCustomerName('');
      setNewCustomerBalance('');
      setCurrentScreen('home');
    } catch (error) {
      setAppError(error instanceof Error ? error.message : String(error));
    } finally {
      setIsAdding(false);
    }
  };

  const deleteCustomer = async (id: string) => {
    if (!user) return;
    try {
      await deleteDoc(doc(db, `users/${user.uid}/customers`, id));
    } catch (error) {
      setAppError(error instanceof Error ? error.message : String(error));
    }
  };

  const addTransaction = async (type: 'gave' | 'received') => {
    if (!user || !selectedCustomer || !transactionAmount) return;

    const amount = parseFloat(transactionAmount);
    const newBalance = type === 'gave' 
      ? selectedCustomer.balance - amount 
      : selectedCustomer.balance + amount;

    try {
      // Add transaction
      await addDoc(collection(db, `users/${user.uid}/customers/${selectedCustomer.id}/transactions`), {
        amount,
        type,
        note: transactionNote,
        date: serverTimestamp()
      });

      // Update customer balance using atomic increment
      await updateDoc(doc(db, `users/${user.uid}/customers`, selectedCustomer.id), {
        balance: increment(type === 'gave' ? -amount : amount)
      });

      setTransactionAmount('');
      setTransactionNote('');
    } catch (error) {
      setAppError(error instanceof Error ? error.message : String(error));
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-green-50 flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-green-600 animate-spin" />
      </div>
    );
  }

  // --- Screens ---

  if (currentScreen === 'language') {
    return (
      <div className="min-h-screen bg-green-100 flex items-center justify-center p-4" dir="rtl">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-3xl p-8 max-w-md w-full shadow-xl border border-green-200"
        >
          <div className="flex justify-center mb-6">
            <div className="w-16 h-16 bg-green-600 rounded-2xl flex items-center justify-center shadow-lg shadow-green-200">
              <Globe className="w-8 h-8 text-white" />
            </div>
          </div>
          <h2 className="text-2xl font-bold text-center mb-8">اپنی زبان منتخب کریں:</h2>
          
          <div className="space-y-3 mb-8">
            {languages.map((lang) => (
              <button
                key={lang}
                onClick={() => setSelectedLanguage(lang)}
                className={`w-full p-4 rounded-xl border-2 transition-all flex items-center justify-between ${
                  selectedLanguage === lang 
                    ? 'border-green-600 bg-green-50 text-green-700 font-bold' 
                    : 'border-slate-100 hover:border-green-200 text-slate-600'
                }`}
              >
                <span>{lang}</span>
                {selectedLanguage === lang && <div className="w-3 h-3 bg-green-600 rounded-full" />}
              </button>
            ))}
          </div>

          <button 
            onClick={user ? () => setCurrentScreen('home') : handleSignIn}
            className="w-full py-4 bg-green-600 hover:bg-green-700 text-white rounded-2xl font-bold shadow-lg shadow-green-100 transition-all active:scale-95 flex items-center justify-center gap-2"
          >
            <span>جاری رکھیں</span>
            <ArrowRight className="w-5 h-5 rotate-180" />
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-green-50 text-slate-900 font-sans selection:bg-green-100" dir="rtl">
      {appError && <ErrorBoundary error={appError} onReset={() => setAppError(null)} />}

      {/* Header */}
      <header className="bg-green-600 text-white sticky top-0 z-10 shadow-md">
        <div className="max-w-3xl mx-auto px-4 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button 
              onClick={() => {
                if (currentScreen === 'customer_details') setCurrentScreen('home');
                else if (currentScreen === 'add_customer') setCurrentScreen('home');
              }}
              className={`${(currentScreen === 'home' || currentScreen === 'language') ? 'hidden' : 'block'} p-2 hover:bg-white/10 rounded-lg`}
            >
              <ArrowRight className="w-5 h-5" />
            </button>
            <div className="w-8 h-8 bg-white/20 rounded-lg flex items-center justify-center">
              <Layout className="w-5 h-5 text-white" />
            </div>
            <h1 className="font-bold text-xl tracking-tight">
              {currentScreen === 'customer_details' ? selectedCustomer?.name : 'اسلام آباد منڈی کھاتہ'}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            {user && (
              <button 
                onClick={handleSignOut}
                className="p-2 hover:bg-white/10 rounded-lg transition-all"
                title="لاگ آؤٹ"
              >
                <LogOut className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6">
        {currentScreen === 'home' && (
          <div className="space-y-6">
            {/* Search Bar */}
            <div className="relative">
              <Search className="absolute right-4 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
              <input 
                type="text" 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="گاہک تلاش کریں..."
                className="w-full h-14 pr-12 pl-4 bg-white border border-green-100 rounded-2xl shadow-sm focus:outline-none focus:ring-2 focus:ring-green-500 focus:border-transparent transition-all placeholder:text-slate-400 text-lg"
              />
            </div>

            {/* Customer List */}
            <div className="space-y-3">
              <AnimatePresence mode="popLayout">
                {filteredCustomers.length === 0 ? (
                  <motion.div 
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="text-center py-20 bg-white rounded-3xl border border-dashed border-green-200"
                  >
                    <p className="text-slate-400 text-lg">
                      {searchQuery ? 'کوئی گاہک نہیں ملا۔' : 'ابھی تک کوئی گاہک نہیں ہے۔'}
                    </p>
                  </motion.div>
                ) : (
                  filteredCustomers.map((customer) => (
                    <motion.div
                      key={customer.id}
                      layout
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.95 }}
                      onClick={() => {
                        setSelectedCustomer(customer);
                        setCurrentScreen('customer_details');
                      }}
                      className="group flex items-center justify-between p-5 bg-white rounded-2xl border border-green-100 shadow-sm transition-all hover:shadow-md hover:border-green-200 cursor-pointer"
                    >
                      <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-green-50 rounded-full flex items-center justify-center text-green-600 font-bold text-xl">
                          👤
                        </div>
                        <div>
                          <h3 className="font-bold text-lg text-slate-800">{customer.name}</h3>
                          <p className={`text-sm font-medium ${customer.balance >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                            بقایا: {customer.balance >= 0 ? '+' : ''}{customer.balance} روپے
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            deleteCustomer(customer.id);
                          }}
                          className="p-2 text-slate-300 hover:text-red-500 hover:bg-red-50 rounded-lg transition-all opacity-0 group-hover:opacity-100"
                        >
                          <Trash2 className="w-5 h-5" />
                        </button>
                        <ArrowRight className="w-5 h-5 text-slate-300 rotate-180" />
                      </div>
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </div>
          </div>
        )}

        {currentScreen === 'add_customer' && (
          <motion.div 
            initial={{ opacity: 0, x: 20 }}
            animate={{ opacity: 1, x: 0 }}
            className="bg-white rounded-3xl p-8 shadow-xl border border-green-100"
          >
            <h2 className="text-2xl font-bold mb-6">نیا گاہک شامل کریں</h2>
            <form onSubmit={addCustomer} className="space-y-6">
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-2">گاہک کا نام</label>
                <input 
                  type="text" 
                  required
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  placeholder="نام درج کریں..."
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-green-500 focus:outline-none transition-all"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-600 mb-2">ابتدائی بقایا (روپے)</label>
                <input 
                  type="number" 
                  value={newCustomerBalance}
                  onChange={(e) => setNewCustomerBalance(e.target.value)}
                  placeholder="0"
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-green-500 focus:outline-none transition-all"
                />
              </div>
              <div className="flex gap-3 pt-4">
                <button 
                  type="submit"
                  disabled={isAdding}
                  className="flex-grow py-4 bg-green-600 hover:bg-green-700 text-white rounded-xl font-bold shadow-lg shadow-green-100 transition-all flex items-center justify-center gap-2"
                >
                  {isAdding ? <Loader2 className="w-5 h-5 animate-spin" /> : <Plus className="w-5 h-5" />}
                  <span>محفوظ کریں</span>
                </button>
                <button 
                  type="button"
                  onClick={() => setCurrentScreen('home')}
                  className="px-8 py-4 bg-slate-100 hover:bg-slate-200 text-slate-600 rounded-xl font-bold transition-all"
                >
                  منسوخ کریں
                </button>
              </div>
            </form>
          </motion.div>
        )}

        {currentScreen === 'customer_details' && selectedCustomer && (
          <div className="space-y-6">
            {/* Balance Card */}
            <div className="bg-white rounded-3xl p-6 shadow-lg border border-green-100">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <p className="text-slate-500 text-sm mb-1">کل بقایا</p>
                  <h2 className={`text-3xl font-bold ${selectedCustomer.balance >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                    {selectedCustomer.balance >= 0 ? '+' : ''}{selectedCustomer.balance} روپے
                  </h2>
                </div>
                <div className="w-16 h-16 bg-green-50 rounded-2xl flex items-center justify-center text-green-600 text-2xl">
                  👤
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-50">
                <div className="text-center">
                  <p className="text-xs text-slate-400 mb-1">کل لیا (وصولی)</p>
                  <p className="text-lg font-bold text-green-600">
                    {transactions.filter(t => t.type === 'received').reduce((acc, t) => acc + t.amount, 0)}
                  </p>
                </div>
                <div className="text-center border-r border-slate-50">
                  <p className="text-xs text-slate-400 mb-1">کل دیا (ادھار)</p>
                  <p className="text-lg font-bold text-red-600">
                    {transactions.filter(t => t.type === 'gave').reduce((acc, t) => acc + t.amount, 0)}
                  </p>
                </div>
              </div>
            </div>

            {/* Transaction Form */}
            <div className="bg-white rounded-3xl p-6 shadow-md border border-green-100 space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <input 
                  type="number" 
                  value={transactionAmount}
                  onChange={(e) => setTransactionAmount(e.target.value)}
                  placeholder="رقم درج کریں"
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-green-500 focus:outline-none transition-all"
                />
                <input 
                  type="text" 
                  value={transactionNote}
                  onChange={(e) => setTransactionNote(e.target.value)}
                  placeholder="تفصیل (اختیاری)"
                  className="w-full p-4 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-green-500 focus:outline-none transition-all"
                />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <button 
                  onClick={() => addTransaction('gave')}
                  className="py-4 bg-red-500 hover:bg-red-600 text-white rounded-xl font-bold shadow-lg shadow-red-100 transition-all flex items-center justify-center gap-2"
                >
                  دیا (ادھار)
                </button>
                <button 
                  onClick={() => addTransaction('received')}
                  className="py-4 bg-green-600 hover:bg-green-700 text-white rounded-xl font-bold shadow-lg shadow-green-100 transition-all flex items-center justify-center gap-2"
                >
                  لیا (وصولی)
                </button>
              </div>
            </div>

            {/* Transaction History */}
            <div className="space-y-3">
              <h3 className="font-bold text-lg px-2">لین دین کی تفصیل</h3>
              <AnimatePresence mode="popLayout">
                {transactions.length === 0 ? (
                  <div className="text-center py-12 bg-white rounded-3xl border border-dashed border-green-200">
                    <p className="text-slate-400">ابھی تک کوئی لین دین نہیں ہوا۔</p>
                  </div>
                ) : (
                  transactions.map((tx) => (
                    <motion.div
                      key={tx.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      className="flex items-center justify-between p-4 bg-white rounded-2xl border border-slate-100 shadow-sm"
                    >
                      <div className="flex items-center gap-4">
                        <div className={`w-10 h-10 rounded-full flex items-center justify-center font-bold ${tx.type === 'gave' ? 'bg-red-50 text-red-600' : 'bg-green-50 text-green-600'}`}>
                          {tx.type === 'gave' ? '↓' : '↑'}
                        </div>
                        <div>
                          <p className="font-bold text-slate-800">{tx.note || (tx.type === 'gave' ? 'دیا' : 'لیا')}</p>
                          <p className="text-xs text-slate-400">
                            {tx.date?.toDate().toLocaleDateString('ur-PK')}
                          </p>
                        </div>
                      </div>
                      <p className={`font-bold ${tx.type === 'gave' ? 'text-red-600' : 'text-green-600'}`}>
                        {tx.type === 'gave' ? '-' : '+'}{tx.amount}
                      </p>
                    </motion.div>
                  ))
                )}
              </AnimatePresence>
            </div>
          </div>
        )}
      </main>

      {/* FAB */}
      {currentScreen === 'home' && (
        <button 
          onClick={() => setCurrentScreen('add_customer')}
          className="fixed bottom-8 left-8 w-16 h-16 bg-green-600 hover:bg-green-700 text-white rounded-full shadow-2xl flex items-center justify-center transition-all active:scale-90 z-20"
          title="نیا گاہک شامل کریں"
        >
          <UserPlus className="w-8 h-8" />
        </button>
      )}
    </div>
  );
}
