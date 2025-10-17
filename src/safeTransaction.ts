import Safe from '@safe-global/protocol-kit'
import SafeApiKit from '@safe-global/api-kit'
import { privateKeyToAccount } from 'viem/accounts';
import dotenv from 'dotenv';
import { base } from 'viem/chains';
import { getAddress } from 'viem'

dotenv.config();

const DELEGATE_PK = process.env.SAFE_DELEGATE_PK!
const SAFE_API_KEY = process.env.SAFE_API_KEY!
const SAFE_ADDRESS_RAW = process.env.SAFE_ADDRESS!
const RPC_URL = process.env.RPC_URL!

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000'

export async function submitDeploymentAsDelegate(
  deploymentBatch: Array<{
    calldata: string;
    orderbookAddress: string;
    action: string;
    token: string;
  }>,
  nonce?: number
) {
  if (!deploymentBatch.length) return { success: false, error: 'empty batch' }

  const SAFE_ADDRESS = getAddress(SAFE_ADDRESS_RAW)
  const delegate = privateKeyToAccount(DELEGATE_PK as `0x${string}`)

  // 1) Init kits (delegate is a registered proposer; not an owner)
  const safe = await Safe.init({
    provider: RPC_URL,
    signer: DELEGATE_PK,      // PK string works; we won't call signTransaction()
    safeAddress: SAFE_ADDRESS
  })
  const api = new SafeApiKit({ chainId: BigInt(base.id), apiKey: SAFE_API_KEY })

  // 2) Build calls array (each is a deployment)
  const txs = deploymentBatch.map(({ calldata, orderbookAddress }) => ({
    to: getAddress(orderbookAddress),
    value: '0',
    data: calldata as `0x${string}`
  }))

  // 3) Create a MultiSend Safe tx by passing an array
  const safeTx = await safe.createTransaction({
    transactions: txs,
    options: nonce !== undefined ? { nonce } : undefined
  })
  const safeTxHash = await safe.getTransactionHash(safeTx)

  // 4) Delegate EIP-712 signature over the SafeTx (owner sig not required for proposal)
  const d = safeTx.data
  const domain = { chainId: base.id, verifyingContract: SAFE_ADDRESS as `0x${string}` }
  const types = {
    SafeTx: [
      { name: 'to', type: 'address' },
      { name: 'value', type: 'uint256' },
      { name: 'data', type: 'bytes' },
      { name: 'operation', type: 'uint8' },
      { name: 'safeTxGas', type: 'uint256' },
      { name: 'baseGas', type: 'uint256' },
      { name: 'gasPrice', type: 'uint256' },
      { name: 'gasToken', type: 'address' },
      { name: 'refundReceiver', type: 'address' },
      { name: 'nonce', type: 'uint256' }
    ]
  } as const
  const message = {
    to: (d.to ?? ZERO_ADDRESS) as `0x${string}`,
    value: BigInt(d.value ?? 0),
    data: (d.data ?? '0x') as `0x${string}`,
    operation: Number(d.operation ?? 0),
    safeTxGas: BigInt(d.safeTxGas ?? 0),
    baseGas: BigInt(d.baseGas ?? 0),
    gasPrice: BigInt(d.gasPrice ?? 0),
    gasToken: (d.gasToken ?? ZERO_ADDRESS) as `0x${string}`,
    refundReceiver: (d.refundReceiver ?? ZERO_ADDRESS) as `0x${string}`,
    nonce: BigInt(d.nonce)
  } as const

  const senderSignature = await delegate.signTypedData({
    domain, types, primaryType: 'SafeTx', message
  })

  // 5) Propose to Base tx-service (shows up in Safe UI because signer is a registered delegate)
  await api.proposeTransaction({
    safeAddress: SAFE_ADDRESS,
    safeTxHash,
    safeTransactionData: safeTx.data,
    senderAddress: delegate.address,
    senderSignature,
    origin: `albion-dca-deploy:batch:${deploymentBatch.length}`
  })

  return {
    success: true,
    hash: safeTxHash,
    queueUrl: `https://app.safe.global/transactions/queue?safe=base:${SAFE_ADDRESS}`
  }
}
