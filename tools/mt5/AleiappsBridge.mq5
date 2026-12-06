//+------------------------------------------------------------------+
//| AleiappsBridge.mq5                                                |
//| Connects this MT5 terminal to trading.aleiapps.com.               |
//| Every 2 seconds it sends the account, open positions, prices the  |
//| site asks for and recently closed trades, and places the orders   |
//| you confirmed on the site (each one exactly once).                |
//|                                                                    |
//| Setup:                                                            |
//| 1. Tools > Options > Expert Advisors: tick "Allow WebRequest for  |
//|    listed URL" and add https://trading.aleiapps.com               |
//| 2. Attach this EA to any one chart, turn on Algo Trading, and     |
//|    paste your bridge key into the BridgeKey input.                |
//| It never trades on its own: it only places orders sent from the   |
//| site after you tap Confirm there.                                 |
//+------------------------------------------------------------------+
#property copyright "Aleiapps LLC"
#property version   "4.00"

#include <Trade\Trade.mqh>

input string BridgeKey   = "";                                   // Bridge key (from setup-mt5.sh)
input string SiteUrl     = "https://trading.aleiapps.com";       // Website
input int    PollSeconds = 2;                                    // How often to check in
input long   Magic       = 20261206;                             // Magic number for site orders

CTrade trade;
string g_want[];          // pairs the site wants prices for
string g_results = "";    // JSON objects of finished commands, resent for a while
datetime g_resultsAt = 0;
string g_done[];          // command ids already handled (never run twice)
int    g_fails = 0;

//+------------------------------------------------------------------+
int OnInit()
  {
   if(StringLen(BridgeKey) < 24)
     {
      Alert("Aleiapps bridge: paste your bridge key into the BridgeKey input.");
      return(INIT_PARAMETERS_INCORRECT);
     }
   trade.SetExpertMagicNumber(Magic);
   trade.SetDeviationInPoints(30);
   EventSetTimer(PollSeconds < 1 ? 1 : PollSeconds);
   Print("Aleiapps bridge started. Orders come only from trades you confirm on the site.");
   return(INIT_SUCCEEDED);
  }
void OnDeinit(const int reason) { EventKillTimer(); }

//+------------------------------------------------------------------+
string Esc(string s)
  {
   StringReplace(s, "\\", "\\\\");
   StringReplace(s, "\"", "\\\"");
   return s;
  }
string Num(double v, int digits) { return DoubleToString(v, digits); }

// Broker symbols can carry a suffix (EURUSD.r, EURUSDm). Find the one for a 6-letter pair.
string FindSymbol(string pair)
  {
   if(SymbolSelect(pair, true)) return pair;
   int total = SymbolsTotal(false);
   for(int i = 0; i < total; i++)
     {
      string name = SymbolName(i, false);
      if(StringFind(name, pair) == 0 && StringLen(name) <= StringLen(pair) + 4)
        {
         if(SymbolSelect(name, true)) return name;
        }
     }
   return "";
  }

bool IsDone(string id)
  {
   for(int i = 0; i < ArraySize(g_done); i++) if(g_done[i] == id) return true;
   return false;
  }
void MarkDone(string id)
  {
   int n = ArraySize(g_done);
   if(n >= 200) { for(int i = 1; i < n; i++) g_done[i - 1] = g_done[i]; n--; ArrayResize(g_done, n); }
   ArrayResize(g_done, n + 1);
   g_done[n] = id;
  }
void AddResult(string json)
  {
   if(g_results != "") g_results += ",";
   g_results += json;
   g_resultsAt = TimeCurrent();
  }

//+------------------------------------------------------------------+
string BuildBody()
  {
   string b = "{\"v\":1,\"ver\":4,\"account\":{";
   b += "\"login\":\"" + IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN)) + "\"";
   b += ",\"server\":\"" + Esc(AccountInfoString(ACCOUNT_SERVER)) + "\"";
   b += ",\"company\":\"" + Esc(AccountInfoString(ACCOUNT_COMPANY)) + "\"";
   b += ",\"currency\":\"" + Esc(AccountInfoString(ACCOUNT_CURRENCY)) + "\"";
   b += ",\"demo\":" + (AccountInfoInteger(ACCOUNT_TRADE_MODE) == ACCOUNT_TRADE_MODE_DEMO ? "true" : "false");
   b += ",\"balance\":" + Num(AccountInfoDouble(ACCOUNT_BALANCE), 2);
   b += ",\"equity\":" + Num(AccountInfoDouble(ACCOUNT_EQUITY), 2);
   b += ",\"profit\":" + Num(AccountInfoDouble(ACCOUNT_PROFIT), 2);

   // closed deals: today's net result and the last 3 days of position closes
   datetime now = TimeCurrent();
   MqlDateTime t; TimeToStruct(now, t); t.hour = 0; t.min = 0; t.sec = 0;
   datetime dayStart = StructToTime(t);
   double today = 0;
   string deals = "";
   int nd = 0;
   if(HistorySelect(now - 3 * 86400, now + 3600))
     {
      int total = HistoryDealsTotal();
      for(int i = total - 1; i >= 0; i--)
        {
         ulong d = HistoryDealGetTicket(i);
         if(d == 0) continue;
         long type = HistoryDealGetInteger(d, DEAL_TYPE);
         if(type != DEAL_TYPE_BUY && type != DEAL_TYPE_SELL) continue;
         long entry = HistoryDealGetInteger(d, DEAL_ENTRY);
         double net = HistoryDealGetDouble(d, DEAL_PROFIT) + HistoryDealGetDouble(d, DEAL_SWAP) + HistoryDealGetDouble(d, DEAL_COMMISSION);
         datetime when = (datetime)HistoryDealGetInteger(d, DEAL_TIME);
         if(when >= dayStart) today += net;
         if((entry == DEAL_ENTRY_OUT || entry == DEAL_ENTRY_OUT_BY) && nd < 300)
           {
            if(deals != "") deals += ",";
            string sym = HistoryDealGetString(d, DEAL_SYMBOL);
            int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
            deals += "{\"pos\":\"" + IntegerToString(HistoryDealGetInteger(d, DEAL_POSITION_ID)) + "\",\"price\":" + Num(HistoryDealGetDouble(d, DEAL_PRICE), dg) +
                     ",\"net\":" + Num(net, 2) + ",\"time\":" + IntegerToString((long)when) + "}";
            nd++;
           }
        }
     }
   b += ",\"today\":" + Num(today, 2) + "}";

   // open positions
   b += ",\"positions\":[";
   int np = PositionsTotal(), written = 0;
   for(int i = 0; i < np; i++)
     {
      ulong tk = PositionGetTicket(i);
      if(tk == 0) continue;
      string sym = PositionGetString(POSITION_SYMBOL);
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      if(written++ > 0) b += ",";
      b += "{\"ticket\":\"" + IntegerToString((long)tk) + "\",\"symbol\":\"" + Esc(sym) + "\"";
      b += ",\"type\":\"" + (PositionGetInteger(POSITION_TYPE) == POSITION_TYPE_SELL ? "sell" : "buy") + "\"";
      b += ",\"volume\":" + Num(PositionGetDouble(POSITION_VOLUME), 2);
      b += ",\"open\":" + Num(PositionGetDouble(POSITION_PRICE_OPEN), dg);
      b += ",\"sl\":" + Num(PositionGetDouble(POSITION_SL), dg);
      b += ",\"tp\":" + Num(PositionGetDouble(POSITION_TP), dg);
      b += ",\"profit\":" + Num(PositionGetDouble(POSITION_PROFIT) + PositionGetDouble(POSITION_SWAP), 2);
      b += ",\"time\":" + IntegerToString(PositionGetInteger(POSITION_TIME)) + "}";
     }
   b += "]";

   // prices the site asked for
   b += ",\"quotes\":{";
   bool first = true;
   for(int i = 0; i < ArraySize(g_want); i++)
     {
      string sym = FindSymbol(g_want[i]);
      if(sym == "")
        {
         if(!first) b += ",";
         first = false;
         b += "\"" + g_want[i] + "\":{\"err\":\"no symbol\"}";
         continue;
        }
      double bid = SymbolInfoDouble(sym, SYMBOL_BID), ask = SymbolInfoDouble(sym, SYMBOL_ASK);
      MqlTick tk;
      if((bid <= 0 || ask <= 0) && SymbolInfoTick(sym, tk) && tk.bid > 0 && tk.ask > 0) { bid = tk.bid; ask = tk.ask; }
      if(bid <= 0 || ask <= 0)
        {
         // no live tick (weekend, or symbol just added): fall back to the last candle close
         double c = iClose(sym, PERIOD_M1, 0);
         if(c <= 0) c = iClose(sym, PERIOD_D1, 0);
         if(c <= 0) { MqlRates r[]; if(CopyRates(sym, PERIOD_D1, 0, 1, r) == 1) c = r[0].close; }
         if(c <= 0)
           {
            if(!first) b += ",";
            first = false;
            b += "\"" + g_want[i] + "\":{\"err\":\"no price, history loading\"}";
            continue;
           }
         bid = c; ask = c;
        }
      // market closed when the last tick is more than 10 minutes older than the server's clock
      bool closed = (TimeTradeServer() - (datetime)SymbolInfoInteger(sym, SYMBOL_TIME)) > 600;
      int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      if(!first) b += ",";
      first = false;
      b += "\"" + g_want[i] + "\":{\"bid\":" + Num(bid, dg) + ",\"ask\":" + Num(ask, dg) + ",\"closed\":" + (closed ? "true" : "false") + "}";
     }
   b += "}";

   // finished commands (resent for 60 seconds so a lost reply doesn't lose the result)
   if(g_results != "" && TimeCurrent() - g_resultsAt > 60) g_results = "";
   b += ",\"deals\":[" + deals + "],\"results\":[" + g_results + "]}";
   return b;
  }

//+------------------------------------------------------------------+
void RunCommand(string id, string side, string pair, double lots, double sl, double tp)
  {
   if(IsDone(id)) return;
   MarkDone(id);
   string sym = FindSymbol(pair);
   if(sym == "") { AddResult("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"" + pair + " not found in this account's symbols\"}"); return; }
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED))
     { AddResult("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"Algo Trading is turned off in MT5\"}"); return; }
   double step = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP), vmin = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN), vmax = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
   if(step <= 0) step = 0.01;
   double vol = MathFloor(lots / step + 1e-9) * step;
   if(vol < vmin || vol > vmax) { AddResult("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"lot size outside this symbol's limits\"}"); return; }
   int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   sl = NormalizeDouble(sl, dg); tp = NormalizeDouble(tp, dg);
   trade.SetTypeFillingBySymbol(sym);
   bool ok = side == "buy" ? trade.Buy(vol, sym, 0.0, sl, tp, "aleiapps") : trade.Sell(vol, sym, 0.0, sl, tp, "aleiapps");
   uint rc = trade.ResultRetcode();
   if(!ok || (rc != TRADE_RETCODE_DONE && rc != TRADE_RETCODE_PLACED && rc != TRADE_RETCODE_DONE_PARTIAL))
     {
      AddResult("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"" + Esc(trade.ResultRetcodeDescription()) + " (" + IntegerToString(rc) + ")\"}");
      return;
     }
   ulong deal = trade.ResultDeal(), order = trade.ResultOrder();
   long posId = 0;
   if(deal > 0 && HistoryDealSelect(deal)) posId = HistoryDealGetInteger(deal, DEAL_POSITION_ID);
   if(posId == 0) posId = (long)order;
   AddResult("{\"id\":\"" + id + "\",\"ok\":true,\"order\":\"" + IntegerToString((long)order) + "\",\"position\":\"" + IntegerToString(posId) +
             "\",\"price\":" + Num(trade.ResultPrice(), dg) + "}");
   Print("Aleiapps bridge: ", side, " ", DoubleToString(vol, 2), " ", sym, " sent from the site (", id, ")");
  }

void ClosePos(string id, ulong ticket)
  {
   if(IsDone(id)) return;
   MarkDone(id);
   if(!PositionSelectByTicket(ticket)) { AddResult("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"position not found\"}"); return; }
   string sym = PositionGetString(POSITION_SYMBOL);
   int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   trade.SetTypeFillingBySymbol(sym);
   bool ok = trade.PositionClose(ticket);
   uint rc = trade.ResultRetcode();
   if(!ok || (rc != TRADE_RETCODE_DONE && rc != TRADE_RETCODE_PLACED && rc != TRADE_RETCODE_DONE_PARTIAL))
     { AddResult("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"" + Esc(trade.ResultRetcodeDescription()) + " (" + IntegerToString(rc) + ")\"}"); return; }
   AddResult("{\"id\":\"" + id + "\",\"ok\":true,\"position\":\"" + IntegerToString((long)ticket) + "\",\"price\":" + Num(trade.ResultPrice(), dg) + "}");
   Print("Aleiapps bridge: closed position ", ticket, " from the site");
  }

void ModifyPos(string id, ulong ticket, double sl, double tp)
  {
   if(IsDone(id)) return;
   MarkDone(id);
   if(!PositionSelectByTicket(ticket)) { AddResult("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"position not found\"}"); return; }
   string sym = PositionGetString(POSITION_SYMBOL);
   int dg = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
   bool ok = trade.PositionModify(ticket, NormalizeDouble(sl, dg), NormalizeDouble(tp, dg));
   uint rc = trade.ResultRetcode();
   if(!ok || (rc != TRADE_RETCODE_DONE && rc != TRADE_RETCODE_PLACED))
     { AddResult("{\"id\":\"" + id + "\",\"ok\":false,\"error\":\"" + Esc(trade.ResultRetcodeDescription()) + " (" + IntegerToString(rc) + ")\"}"); return; }
   AddResult("{\"id\":\"" + id + "\",\"ok\":true,\"position\":\"" + IntegerToString((long)ticket) + "\"}");
   Print("Aleiapps bridge: changed stop/target of position ", ticket, " from the site");
  }

void HandleReply(string txt)
  {
   string lines[];
   int n = StringSplit(txt, '\n', lines);
   for(int i = 0; i < n; i++)
     {
      string f[];
      int k = StringSplit(lines[i], '|', f);
      if(k <= 0) continue;
      if(f[0] == "CMD" && k >= 7)
         RunCommand(f[1], f[2], f[3], StringToDouble(f[4]), StringToDouble(f[5]), StringToDouble(f[6]));
      else if(f[0] == "CLOSE" && k >= 3)
         ClosePos(f[1], (ulong)StringToInteger(f[2]));
      else if(f[0] == "MODIFY" && k >= 5)
         ModifyPos(f[1], (ulong)StringToInteger(f[2]), StringToDouble(f[3]), StringToDouble(f[4]));
      else if(f[0] == "WANT" && k >= 2)
         StringSplit(f[1], ',', g_want);
     }
  }

//+------------------------------------------------------------------+
void OnTimer()
  {
   string body = BuildBody();
   char data[], result[];
   int len = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(len > 0) ArrayResize(data, len - 1); // drop the trailing zero
   string headers = "Content-Type: application/json\r\nX-MT5-Key: " + BridgeKey + "\r\n", rh;
   ResetLastError();
   int code = WebRequest("POST", SiteUrl + "/api/mt5/sync", headers, 8000, data, result, rh);
   if(code == -1)
     {
      g_fails++;
      if(g_fails == 1 || g_fails % 30 == 0)
         Print("Aleiapps bridge: cannot reach ", SiteUrl, " (error ", GetLastError(), "). Add it under Tools > Options > Expert Advisors > Allow WebRequest.");
      return;
     }
   if(code == 401) { if(g_fails++ % 30 == 0) Print("Aleiapps bridge: the site refused the bridge key. Check BridgeKey."); return; }
   if(code != 200) { if(g_fails++ % 30 == 0) Print("Aleiapps bridge: site answered ", code); return; }
   g_fails = 0;
   HandleReply(CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8));
  }
//+------------------------------------------------------------------+
