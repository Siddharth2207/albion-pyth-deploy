import fs from 'fs';
import YAML from 'yaml';
import { Config, TokenDetail } from './types';
import { getDcaDeploymentArgs } from './getDeploymentCallData';

async function main(){
    // Read the YAML file
    const file = fs.readFileSync('./src/order.add.config.yaml', 'utf8');
    const config = YAML.parse(file);



    // Correct mapping logic for select-tokens including vaults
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

    // Explicitly handle string indices for 'pyth-acutions'
    const actions: (keyof Config['pyth-acutions'])[] = ['buy', 'sell'];
    for (const action of actions) {
    if (config['pyth-acutions'][action]) {
        for (const tokenKey of Object.keys(config['pyth-acutions'][action])) {
        const entry = config['pyth-acutions'][action][tokenKey];
        if (entry['select-tokens']) {
            entry['select-tokens'] = mapSelection(entry['select-tokens']);
        }
        }
    }
    }

    // Convert kebab-case to camelCase
    const toCamelCase = (str: string): string => {
    return str.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
    };

    // Convert object keys from kebab-case to camelCase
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

    // Convert pyth-acutions to array format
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

    // Update the config with mapped token values and convert to array
    const updatedConfig = convertToArray(config);
    // console.log(updatedConfig);
    // console.log(JSON.stringify(updatedConfig, null, 2));

    await getDcaDeploymentArgs(updatedConfig.pythAcutionsArray);
}
main()

