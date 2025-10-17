import { DotrainOrderGui } from '@rainlanguage/orderbook';
import { HermesClient } from '@pythnetwork/hermes-client';
import { submitDeploymentAsDelegate } from './safeTransaction';
import Safe from '@safe-global/protocol-kit';


export const getDcaDeploymentArgs = async (actions: any[], batchSize: number = 5) => {
    const BATCH_SIZE = batchSize; // Process actions in batches
    
    // Prepare all deployment data first
    const deploymentData = [];
    
    for(const action of actions) {
        const dcaStrategy = await (
            await fetch(
                `https://raw.githubusercontent.com/rainlanguage/rain.strategies/b051cdb7b9ef5e65ab58a16a5b7a1c4eb522039d/src/auction-dca.rain`
            )
        ).text();
        const guiResult = await DotrainOrderGui.newWithDeployment(dcaStrategy, 'base-pyth-inv');
        if (guiResult.error) {
            throw new Error(`Failed to create GUI: ${guiResult.error.readableMsg}`);
        }
        let gui = guiResult.value;

        if (action.action === 'buy') {
            gui = await getBuyDeploymentArgs(gui, action);
        } 
        if (action.action === 'sell') {
            gui = await getSellDeploymentArgs(gui, action);
        }
        const deploymentArgs = await gui.getDeploymentTransactionArgs('0x19f95a84aa1C48A2c6a7B2d5de164331c86D030C');

        if (deploymentArgs.value) {
            deploymentData.push({
                calldata: deploymentArgs.value.deploymentCalldata,
                orderbookAddress: deploymentArgs.value.orderbookAddress,
                action: action.action,
                token: action.token
            });
        }
    }

    // Process in batches
    const safe = await Safe.init({
        provider: process.env.RPC_URL!,
        signer: process.env.SAFE_DELEGATE_PK!,
        safeAddress: process.env.SAFE_ADDRESS!
    });
    const baseNonce = await safe.getNonce();

    for (let i = 0; i < deploymentData.length; i += BATCH_SIZE) {
        const batch = deploymentData.slice(i, i + BATCH_SIZE);
        const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
        
        console.log(`Processing batch #${batchNumber} with ${batch.length} deployments`);
        
        const result = await submitDeploymentAsDelegate(batch, baseNonce + batchNumber - 1);
        
        if (result.success) {
            console.log(`✅ Proposed batch #${batchNumber} (${batch.length} deployments)`);
            console.log(`   SafeTxHash: ${result.hash}`);
            console.log(`   Queue URL: ${result.queueUrl}`);
        } else {
            console.error(`❌ Batch #${batchNumber} failed:`, result.error);
        }
    }
}

const getBuyDeploymentArgs = async (gui: DotrainOrderGui, action: any) => {
    await gui.setSelectToken('output', action.selectTokens.output.token.address);
    await gui.setSelectToken('input', action.selectTokens.input.token.address);
    gui.setFieldValue('time-per-amount-epoch', action.timePerAmountEpoch.toString());
    gui.setFieldValue('amount-per-epoch', action.amountPerEpoch.toString());
    gui.setFieldValue('max-trade-amount', action.maxTradeAmount.toString());
    gui.setFieldValue('min-trade-amount', action.minTradeAmount.toString());
    gui.setFieldValue('time-per-trade-epoch', action.timePerTradeEpoch.toString());
    gui.setFieldValue('next-trade-multiplier', action.nextTradeMultiplier.toString());
    gui.setFieldValue('pyth-pair', action.selectTokens.input.token.pythPair);

    gui.setVaultId(false, 0, action.selectTokens.output.vault);
    gui.setVaultId(true, 0, action.selectTokens.input.vault);
    return gui;
}

const getSellDeploymentArgs = async (gui: DotrainOrderGui, action: any) => {
    await gui.setSelectToken('output', action.selectTokens.output.token.address);
    await gui.setSelectToken('input', action.selectTokens.input.token.address);


    const connection = new HermesClient("https://hermes.pyth.network", {});
    const priceUpdates = await connection.getLatestPriceUpdates([action.selectTokens.output.token.pythFeed]);
    if(priceUpdates.parsed?.[0]?.price) {
        const priceData = priceUpdates.parsed[0] as { price: { price: string; expo: number } };
        const currentPrice = Number(priceData.price.price) * 10 ** priceData.price.expo;

        gui.setFieldValue('time-per-amount-epoch', action.timePerAmountEpoch.toString());
        gui.setFieldValue('amount-per-epoch', Number(action.amountPerEpoch/currentPrice).toFixed(18).toString());
        gui.setFieldValue('max-trade-amount', Number(action.maxTradeAmount/currentPrice).toFixed(18).toString());
        gui.setFieldValue('min-trade-amount', Number(action.minTradeAmount/currentPrice).toFixed(18).toString());
        gui.setFieldValue('time-per-trade-epoch', action.timePerTradeEpoch.toString());
        gui.setFieldValue('next-trade-multiplier', action.nextTradeMultiplier.toString());
        gui.setFieldValue('pyth-pair', action.selectTokens.output.token.pythPair);

        gui.setVaultId(false, 0, action.selectTokens.output.vault);
        gui.setVaultId(true, 0, action.selectTokens.input.vault);
        return gui;
    }
    else {
        throw new Error('No price updates found');
    }
}