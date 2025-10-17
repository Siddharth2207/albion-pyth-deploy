#!/usr/bin/env node

import { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import YAML from 'yaml';
import { Config, TokenDetail } from './types';
import { getDcaDeploymentArgs } from './getDeploymentCallData';
import { RaindexClient } from '@rainlanguage/orderbook';
import { settingsYaml } from './network';
import dotenv from 'dotenv';
dotenv.config();

const program = new Command();

program
  .name('albion-deploy')
  .description('Deploy DCA strategies to Safe wallet via Pyth auctions')
  .version('1.0.0');

program
  .command('deploy')
  .description('Deploy DCA strategies from YAML configuration')
  .option('-c, --config <path>', 'Path to YAML configuration file', './src/order.add.config.yaml')
  .option('-b, --batch-size <number>', 'Number of deployments per batch', '5')
  .action(async (options) => {
    try {
      const configPath = path.resolve(options.config);
      if (!fs.existsSync(configPath)) {
        console.error(`Configuration file not found: ${configPath}`);
        process.exit(1);
      }

      const file = fs.readFileSync(configPath, 'utf8');
      const config = YAML.parse(file);

      if (!config.tokens || !config['pyth-acutions']) {
        console.error('Invalid configuration: missing tokens or pyth-acutions section');
        process.exit(1);
      }

      await processDeployment(config, parseInt(options.batchSize));

    } catch (error) {
      console.error('Error:', error instanceof Error ? error.message : error);
      process.exit(1);
    }
  });

program
  .command('validate')
  .description('Validate YAML configuration without deploying')
  .option('-c, --config <path>', 'Path to YAML configuration file', './src/order.add.config.yaml')
  .action(async (options) => {
    try {
      const configPath = path.resolve(options.config);
      if (!fs.existsSync(configPath)) {
        console.error(`Configuration file not found: ${configPath}`);
        process.exit(1);
      }

      const file = fs.readFileSync(configPath, 'utf8');
      const config = YAML.parse(file);

      const errors = validateConfig(config);
      
      if (errors.length === 0) {
        console.log('Configuration is valid!');
      } else {
        console.error('Configuration validation failed:');
        errors.forEach(error => console.error(`  - ${error}`));
        process.exit(1);
      }

    } catch (error) {
      console.error('Error:', error instanceof Error ? error.message : error);
      process.exit(1);
    }
  });

program
  .command('remove')
  .description('Remove DCA strategies from Safe wallet using order hashes from config')
  .option('-c, --config <path>', 'Path to YAML configuration file', './src/order.add.config.yaml')
  .action(async (options) => {
    try {
      await handleRemoveCommand(options);
    } catch (error) {
      console.error('Error:', error instanceof Error ? error.message : error);
      process.exit(1);
    }
  });

program
  .command('deposit')
  .description('Deposit funds to DCA strategies')
  .option('-c, --config <path>', 'Path to YAML configuration file', './src/order.add.config.yaml')
  .option('-a, --amount <amount>', 'Amount to deposit')
  .option('-t, --token <token>', 'Token to deposit')
  .action(async (options) => {
    try {
      await handleDepositCommand(options);
    } catch (error) {
      console.error('Error:', error instanceof Error ? error.message : error);
      process.exit(1);
    }
  });

program
  .command('withdraw')
  .description('Withdraw funds from DCA strategies')
  .option('-c, --config <path>', 'Path to YAML configuration file', './src/order.add.config.yaml')
  .option('-a, --amount <amount>', 'Amount to withdraw')
  .option('-t, --token <token>', 'Token to withdraw')
  .option('--confirm', 'Skip confirmation prompt')
  .action(async (options) => {
    try {
      await handleWithdrawCommand(options);
    } catch (error) {
      console.error('Error:', error instanceof Error ? error.message : error);
      process.exit(1);
    }
  });

async function processDeployment(config: Config, batchSize: number) {
  const mapSelection = (selection: { output: TokenDetail; input: TokenDetail }) => {
    return {
      output: {
        token: config.tokens[selection.output.token],
        vault: config.vaults[selection.output.vault]
      },
      input: {
        token: config.tokens[selection.input.token],
        vault: config.vaults[selection.input.vault]
      }
    };
  };

  const actions: (keyof Config['pyth-acutions'])[] = ['buy', 'sell'];
  for (const action of actions) {
    if (config['pyth-acutions'][action]) {
      for (const tokenKey of Object.keys(config['pyth-acutions'][action])) {
        const entry = config['pyth-acutions'][action][tokenKey];
        if (entry['select-tokens']) {
          entry['select-tokens'] = mapSelection(entry['select-tokens']) as any;
        }
      }
    }
  }

  const toCamelCase = (str: string): string => {
    return str.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  };

  const convertKeysToCamelCase = (obj: any): any => {
    if (Array.isArray(obj)) {
      return obj.map(convertKeysToCamelCase);
    } else if (obj !== null && typeof obj === 'object') {
      const converted: any = {};
      for (const key in obj) {
        const camelKey = toCamelCase(key);
        converted[camelKey] = convertKeysToCamelCase(obj[key]);
      }
      return converted;
    }
    return obj;
  };

  const convertToArray = (config: Config) => {
    const actionsArray: Array<{
      action: 'buy' | 'sell';
      token: string;
      [key: string]: any;
    }> = [];
    
    for (const action of ['buy', 'sell'] as const) {
      if (config['pyth-acutions'][action]) {
        for (const tokenKey of Object.keys(config['pyth-acutions'][action])) {
          const entry = config['pyth-acutions'][action][tokenKey];
          actionsArray.push({
            action,
            token: tokenKey,
            ...convertKeysToCamelCase(entry)
          });
        }
      }
    }
    
    return {
      ...convertKeysToCamelCase(config),
      pythAcutionsArray: actionsArray
    };
  };

  const updatedConfig = convertToArray(config);
  await getDcaDeploymentArgs(updatedConfig.pythAcutionsArray, batchSize);
}

function validateConfig(config: any): string[] {
  const errors: string[] = [];

  if (!config.tokens) {
    errors.push('Missing "tokens" section');
  } else {
    for (const [key, token] of Object.entries(config.tokens)) {
      if (!(token as any).address) errors.push(`Token "${key}" missing address`);
      if (!(token as any).symbol) errors.push(`Token "${key}" missing symbol`);
      if (!(token as any).decimals) errors.push(`Token "${key}" missing decimals`);
    }
  }

  if (!config.vaults) {
    errors.push('Missing "vaults" section');
  } else {
    for (const [key, vault] of Object.entries(config.vaults)) {
      if (!vault || typeof vault !== 'string') {
        errors.push(`Vault "${key}" has invalid address`);
      }
    }
  }

  if (!config['pyth-acutions']) {
    errors.push('Missing "pyth-acutions" section');
  } else {
    if (!config['pyth-acutions'].buy && !config['pyth-acutions'].sell) {
      errors.push('No buy or sell actions defined');
    }
  }

  return errors;
}

async function handleRemoveCommand(options: any) {
  const configPath = path.resolve(options.config);
  if (!fs.existsSync(configPath)) {
    console.error(`Configuration file not found: ${configPath}`);
    return;
  }

  const file = fs.readFileSync(configPath, 'utf8');
  const config = YAML.parse(file);

  if (!config.remove || !Array.isArray(config.remove) || config.remove.length === 0) {
    console.error('No order hashes found in remove section of configuration');
    return;
  }

  const orderHashes = config.remove;

  try {
    const response = await fetch(settingsYaml);
    if (!response.ok) {
      throw new Error(`Failed to fetch Raindex configuration: ${response.status} ${response.statusText}`);
    }

    const yamlConfig = await response.text();
    const clientResult = await RaindexClient.new([yamlConfig]);

    if (clientResult.error) {
      throw new Error(`Failed to create RaindexClient: ${clientResult.error.readableMsg}`);
    }

    const removeCalldataBatch = [];
    for (const orderHash of orderHashes) {
      try {
        const orderResult = await clientResult.value.getOrderByHash(
          8453,
          '0x881cf4c0764e733d9C387f3858eE87CcA04AFFe0',
          orderHash
        );
        
        if (orderResult.error || !orderResult.value) {
          console.log(`Order not found: ${orderHash}`);
          continue;
        }
        
        const removeOrderCalldata = await orderResult.value.getRemoveCalldata();
        if (removeOrderCalldata.error) {
          console.log(`Error getting remove order calldata: ${removeOrderCalldata.error.readableMsg}`);
          continue;
        }
        
        removeCalldataBatch.push({
          calldata: removeOrderCalldata.value,
          orderbookAddress: orderResult.value.orderbook,
          action: 'remove',
          token: orderHash
        });
        
      } catch (error) {
        console.log(`Error fetching order ${orderHash}:`, error);
      }
    }

    if (removeCalldataBatch.length === 0) {
      console.log('No orders found or no valid remove calldata generated');
      return;
    }

    const { submitDeploymentAsDelegate } = await import('./safeTransaction');
    const result = await submitDeploymentAsDelegate(removeCalldataBatch);
    
    if (result.success) {
      console.log('Remove transactions submitted successfully!');
      console.log(`SafeTxHash: ${result.hash}`);
      console.log(`Queue URL: ${result.queueUrl}`);
    } else {
      console.error('Failed to submit remove transactions:', result.error);
    }

  } catch (error) {
    console.error('Failed to fetch orders:', error);
  }
}

async function handleDepositCommand(options: any) {
  const configPath = path.resolve(options.config);
  if (!fs.existsSync(configPath)) {
    console.error(`Configuration file not found: ${configPath}`);
    return;
  }

  if (!options.amount) {
    console.error('Please specify --amount to deposit');
    return;
  }

  if (!options.token) {
    console.error('Please specify --token to deposit');
    return;
  }

  const file = fs.readFileSync(configPath, 'utf8');
  const config = YAML.parse(file);

  if (!config.tokens[options.token]) {
    console.error(`Token "${options.token}" not found in configuration`);
    return;
  }

  const tokenInfo = config.tokens[options.token];
  console.log(`Depositing ${options.amount} ${tokenInfo.symbol}`);
  console.log('Deposit functionality requires implementation');
}

async function handleWithdrawCommand(options: any) {
  const configPath = path.resolve(options.config);
  if (!fs.existsSync(configPath)) {
    console.error(`Configuration file not found: ${configPath}`);
    return;
  }

  if (!options.amount) {
    console.error('Please specify --amount to withdraw');
    return;
  }

  if (!options.token) {
    console.error('Please specify --token to withdraw');
    return;
  }

  const file = fs.readFileSync(configPath, 'utf8');
  const config = YAML.parse(file);

  if (!config.tokens[options.token]) {
    console.error(`Token "${options.token}" not found in configuration`);
    return;
  }

  const tokenInfo = config.tokens[options.token];
  console.log(`Withdrawing ${options.amount} ${tokenInfo.symbol}`);
  
  if (!options.confirm) {
    console.log('Use --confirm to proceed with withdrawal');
    return;
  }

  console.log('Withdrawal functionality requires implementation');
}

program.parse();
