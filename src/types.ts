export type Token = {
    address: string;
    symbol: string;
    decimals: number;
    "pyth-feed"?: string;
    "pyth-pair"?: string;
  };
  
  
  export type PythAction = {
    [key: string]: {
      "time-per-amount-epoch": number;
      "amount-per-epoch": number;
      "max-trade-amount": number;
      "min-trade-amount": number;
      "time-per-trade-epoch": number;
      "next-trade-multiplier": number;
      "select-tokens": SelectTokens;
    };
  };
  
  export type Config = {
    vaults: { [key: string]: string };
    tokens: { [key: string]: Token };
    "pyth-acutions": {
      buy: PythAction;
      sell: PythAction;
    };
  };

  export type TokenDetail = {
    token: string;
    vault: string;
  };
  
  export type SelectTokens = {
    output: TokenDetail;
    input: TokenDetail;
  };