const hre = require("hardhat");                                                                
                                                                                                 
  async function main() {                                                                        
    const address = "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512";                                
    const c = await hre.ethers.getContractAt("FlightInsurance", address);                        
    console.log("oracle:", await c.oracle());                                                    
    console.log("treasury:", await c.treasury());                                                
  }                                                                                              
                                                                                                 
  main().catch((err) => {
    console.error(err);                                                                          
    process.exit(1);                                                                             
  }); 